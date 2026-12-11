// All /admin pages and actions. Nothing here is reachable without a valid database session, except the
// sign-in, forgot/reset password and (on your own computer only) first-time setup pages.
import express from 'express';
import multer from 'multer';
import { sendHtml, originGuard, rateLimit, parseCookies, attachment } from '../security.js';
import { authenticate, createUser, countUsers, findUserByEmail, findUserById, listUsers, setPassword, setDisabled, unlock, createResetToken, findResetToken, useResetToken, audit, normEmail, validEmail, ROLES } from '../auth/users.js';
import { createSession, readSession, destroySession, destroyUserSessions, countUserSessions } from '../auth/sessions.js';
import { passwordProblem, verifyPassword } from '../auth/password.js';
import { requestCustomerReset } from '../auth/customers.js';
import * as wa from '../whatsapp.js';
import * as fileStore from '../files.js';
import { renderDashboard, renderBookingsPage, renderCsv } from '../adminView.js';
import { LEAD_STATUSES } from '../pgStore.js';
import { isUuid } from '../repo.js';
import * as pages from './pages.js';
import * as auth from './authPages.js';
import * as shopPages from './shopPages.js';
import { ORDER_STATUSES } from '../shopRepo.js';

const BOOKING_ID = /^[A-Za-z0-9-]{4,40}$/;
const INFO = { expired: 'Your session ended. Please sign in again.', signedout: 'You are signed out.', reset: 'Password changed. Please sign in.', changed: 'Password changed. Please sign in again.' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isLoopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

export function createAdminRouter({ repo, cfg, log, store, mailer, storages }) {
  const r = express.Router();
  const SESSION_COOKIE = cfg.prod ? '__Host-hp_session' : 'hp_session'; // __Host- makes browsers insist on Secure + this site only
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const ctxOf = (req) => ({ ip: req.ip || '', ua: req.get('user-agent') || '' });

  const setSessionCookie = (req, res, id) => res.cookie(SESSION_COOKIE, id, { httpOnly: true, secure: cfg.prod || req.secure, sameSite: 'strict', path: '/', maxAge: cfg.sessionMaxHours * 3600e3 });
  const clearSessionCookie = (req, res) => res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: cfg.prod || req.secure, sameSite: 'strict', path: '/' });
  const flash = (res, type, text) => res.cookie('hp_flash', JSON.stringify({ type, text: String(text).slice(0, 300) }), { httpOnly: true, sameSite: 'strict', path: '/admin', maxAge: 60e3 });
  const takeFlash = (req, res) => {
    const raw = parseCookies(req.headers.cookie).hp_flash;
    if (!raw) return null;
    res.clearCookie('hp_flash', { path: '/admin' });
    try { const f = JSON.parse(raw); return typeof f.text === 'string' ? { type: f.type === 'ok' ? 'ok' : 'err', text: f.text } : null; } catch { return null; }
  };

  const setupAllowed = async (req) =>
    !cfg.prod && !cfg.trustProxy && isLoopback(req) && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.get('host') || '') && (await countUsers(repo)) === 0;

  r.use(originGuard);
  r.use(express.urlencoded({ extended: false, limit: '20kb' }));
  r.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  // ---- who is this? ----
  r.use(wrap(async (req, _res, next) => {
    req.admin = null;
    const id = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (id) {
      const session = await readSession(repo, cfg, id);
      const user = session ? await findUserById(repo, session.userId) : null;
      if (session && user && !user.disabled) req.admin = { user, session, sessionId: id };
    }
    req.hadCookie = Boolean(id);
    next();
  }));

  const loginLimiter = rateLimit({ windowMs: 10 * 60e3, max: cfg.loginRateMax, message: 'Too many sign-in attempts. Please wait a few minutes.' });
  const forgotLimiter = rateLimit({ windowMs: 60 * 60e3, max: cfg.forgotRateMax, message: 'Too many requests. Please try again later.' });

  // ================= before sign-in =================
  r.get('/login', wrap(async (req, res) => {
    if (req.admin) return res.redirect(302, '/admin');
    if ((await countUsers(repo)) === 0) {
      if (await setupAllowed(req)) return res.redirect(302, '/admin/setup');
      return sendHtml(res, auth.loginPage({ hint: 'No admin account exists yet. On the server, run: npm run admin -- create' }));
    }
    sendHtml(res, auth.loginPage({ info: INFO[req.query.m] || '', next: req.query.next }));
  }));

  r.post('/login', loginLimiter, wrap(async (req, res) => {
    const email = normEmail(req.body.email), password = String(req.body.password || '').slice(0, 300), next = String(req.body.next || '');
    const result = email && password ? await authenticate(repo, email, password) : { reason: 'invalid' };
    if (result.user && !result.reason) {
      const id = await createSession(repo, cfg, result.user, ctxOf(req));
      setSessionCookie(req, res, id);
      await audit(repo, 'login_success', { user: result.user, ...ctxOf(req) });
      const target = /^\/admin(\/[A-Za-z0-9._~%\/-]*)?$/.test(next) && !next.includes('//') && !next.includes('..') ? next : '/admin';
      return res.redirect(303, target);
    }
    await audit(repo, result.reason === 'locked' ? 'login_locked' : 'login_failed', { email, ...ctxOf(req) });
    log.warn('admin login failed', { email, ip: req.ip, reason: result.reason });
    await sleep(400); // slows down guessing
    // One message for wrong email, wrong password and a locked account, so nothing is given away.
    sendHtml(res, auth.loginPage({ error: 'Incorrect email or password, or the account is temporarily locked. After 5 wrong tries an account is locked for 15 minutes.', next }), 401);
  }));

  r.post('/logout', wrap(async (req, res) => {
    if (req.admin) { await destroySession(repo, req.admin.sessionId); await audit(repo, 'logout', { user: req.admin.user, ...ctxOf(req) }); }
    clearSessionCookie(req, res);
    res.redirect(303, '/admin/login?m=signedout');
  }));

  r.get('/forgot', (req, res) => sendHtml(res, auth.forgotPage({ configured: mailer.configured })));
  r.post('/forgot', forgotLimiter, wrap(async (req, res) => {
    if (!mailer.configured) return sendHtml(res, auth.forgotPage({ configured: false }));
    const email = normEmail(req.body.email);
    const user = validEmail(email) ? await findUserByEmail(repo, email) : null;
    if (user && !user.disabled) {
      const token = await createResetToken(repo, user);
      if (token) {
        const base = cfg.publicBaseUrl || `http://localhost:${cfg.port}`; // never built from the Host header
        mailer.send({ to: user.email, subject: 'Reset your Helppora admin password', text: `Someone asked to reset the password for your Helppora admin account.\n\nOpen this link within 30 minutes (it works once):\n${base}/admin/reset?token=${token}\n\nIf this was not you, ignore this email: your password stays the same.` })
          .catch((e) => log.error('reset email failed', { error: e }));
        await audit(repo, 'reset_requested', { user, ...ctxOf(req) });
      }
    } else await sleep(150);
    sendHtml(res, auth.forgotSentPage()); // same answer whether or not the email exists
  }));

  r.get('/reset', wrap(async (req, res) => {
    const t = String(req.query.token || '');
    if (!(await findResetToken(repo, t))) return sendHtml(res, auth.resetInvalidPage(), 400);
    sendHtml(res, auth.resetPage({ token: t }));
  }));
  r.post('/reset', forgotLimiter, wrap(async (req, res) => {
    const t = String(req.body.token || ''), pw = String(req.body.password || ''), conf = String(req.body.confirm || '');
    const rec = await findResetToken(repo, t);
    if (!rec) return sendHtml(res, auth.resetInvalidPage(), 400);
    const user = await findUserById(repo, rec.userId);
    const problem = passwordProblem(pw, user?.email) || (pw !== conf ? 'The two passwords do not match.' : null);
    if (problem) return sendHtml(res, auth.resetPage({ token: t, error: problem }), 400);
    if (!user || user.disabled || !(await useResetToken(repo, t))) return sendHtml(res, auth.resetInvalidPage(), 400);
    await setPassword(repo, user.id, pw);
    await destroyUserSessions(repo, user.id); // signs the account out everywhere
    await audit(repo, 'password_reset', { user, ...ctxOf(req) });
    res.redirect(303, '/admin/login?m=reset');
  }));

  // First-time setup: only on your own computer, only while there is no admin account at all.
  r.get('/setup', wrap(async (req, res) => (await setupAllowed(req)) ? sendHtml(res, auth.setupPage()) : res.redirect(302, '/admin/login')));
  r.post('/setup', wrap(async (req, res) => {
    if (!(await setupAllowed(req))) return res.status(403).type('text').send('Not allowed.');
    const email = normEmail(req.body.email), pw = String(req.body.password || ''), conf = String(req.body.confirm || '');
    const problem = !validEmail(email) ? 'Enter a valid email address.' : passwordProblem(pw, email) || (pw !== conf ? 'The two passwords do not match.' : null);
    if (problem) return sendHtml(res, auth.setupPage({ error: problem }), 400);
    let user;
    try { user = await createUser(repo, { email, name: req.body.name, role: 'owner', password: pw }); } catch { return res.redirect(302, '/admin/login'); }
    setSessionCookie(req, res, await createSession(repo, cfg, user, ctxOf(req)));
    await audit(repo, 'owner_created', { user, ...ctxOf(req) });
    res.redirect(303, '/admin');
  }));

  // ================= everything below needs a signed-in admin =================
  r.use((req, res, next) => {
    if (req.admin) return next();
    if (req.method !== 'GET') return res.status(401).type('text').send('Please sign in.');
    if (req.path.endsWith('.csv')) return res.status(401).type('text').send('Please sign in.');
    const nextUrl = req.originalUrl.split('?')[0];
    res.redirect(302, `/admin/login?${req.hadCookie ? 'm=expired&' : ''}next=${encodeURIComponent(nextUrl)}`);
  });

  const owner = (req, res, next) => (req.admin.user.role === 'owner' ? next() : res.status(403).type('text').send('Only an owner can do this.'));

  // Common page data: navigation badges, who is signed in, any one-time message.
  async function pageCtx(req, res) {
    const [unread, waStats, shop] = await Promise.all([repo.unreadNotifications(), repo.waStats(), repo.shopStats()]);
    const me = req.admin.user;
    return {
      user: me.name || me.email, flash: takeFlash(req, res), waConfigured: wa.configured(cfg), unread,
      nav: [
        { href: '/admin', label: 'Dashboard', key: 'dash' }, { href: '/admin/bookings', label: 'Bookings &amp; enquiries', key: 'list' }, { href: '/admin/customers', label: 'Customers', key: 'cust' },
        { href: '/admin/orders', label: 'Orders', key: 'orders' }, { href: '/admin/payments', label: 'Payments', key: 'pay', badge: shop.paymentsToVerify }, { href: '/admin/subscriptions', label: 'Subscriptions', key: 'subs' },
        { href: '/admin/services', label: 'Services', key: 'svc' }, { href: '/admin/shop-settings', label: 'Plans &amp; payment', key: 'shopset' },
        { href: '/admin/files', label: 'Files', key: 'files' },
        { href: '/admin/notifications', label: 'Notifications', key: 'noti', badge: unread }, { href: '/admin/settings', label: 'Settings', key: 'settings' },
      ],
      canDelete: (f) => me.role === 'owner' || f.uploadedBy === me.email,
    };
  }
  const back = (res, to, type, text) => { flash(res, type, text); res.redirect(303, to); };

  // ---- dashboard and bookings ----
  r.get('/', wrap(async (req, res) => {
    const o = await pageCtx(req, res);
    const [rows, leads, wstats, fstats, recent] = await Promise.all([store.list(), store.leadCounts(), wa.waStats(repo), fileStore.fileStats(repo), repo.listNotifications(5)]);
    const [shopStats, subCounts] = await Promise.all([repo.shopStats(), repo.subscriptionCounts()]);
    const extraHtml = shopPages.shopDashboardExtras({ shop: { paymentsToVerify: shopStats.paymentsToVerify, orders: shopStats.orders, ordersPending: shopStats.ordersPending, revenue: shopStats.revenue }, subs: subCounts })
      + pages.dashboardExtras({ leads, wa: wstats, files: fstats, unread: o.unread, recent, waConfigured: o.waConfigured });
    sendHtml(res, renderDashboard(rows, { user: o.user, storeName: 'Supabase', nav: o.nav, flash: o.flash, extraHtml, detailLinks: true }));
  }));
  r.get('/bookings', wrap(async (req, res) => {
    const o = await pageCtx(req, res);
    sendHtml(res, renderBookingsPage(await store.list(), { user: o.user, storeName: 'Supabase', nav: o.nav, flash: o.flash, leads: true, detailLinks: true }));
  }));
  r.get('/bookings.csv', wrap(async (req, res) => {
    await audit(repo, 'csv_export', { user: req.admin.user, ...ctxOf(req) });
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="helppora-bookings.csv"' }).send(renderCsv(await store.list()));
  }));

  r.get('/customers', wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const o = await pageCtx(req, res);
    sendHtml(res, shopPages.customersWithShopPage(o, await repo.listCustomersWithSubscription(q), q));
  }));

  // A reset link for a customer who cannot log in. Staff send it to them (for example on WhatsApp). Shown once, works once.
  r.post('/customers/:id/reset-link', wrap(async (req, res) => {
    const c = await repo.customerById(req.params.id);
    if (!c) return res.status(404).type('text').send('Not found');
    const made = c.disabled ? null : await requestCustomerReset(repo, c.email, { maxPerHour: 10 });
    if (!made) return back(res, '/admin/customers', 'err', 'A link could not be made. This customer is disabled, or 10 links were made in the last hour.');
    await audit(repo, 'customer_reset_link', { user: req.admin.user, detail: c.id, ...ctxOf(req) });
    const base = cfg.publicBaseUrl || `${req.protocol}://${req.get('host')}`;
    res.set('Cache-Control', 'no-store');
    sendHtml(res, shopPages.customerResetLinkPage(await pageCtx(req, res), c, `${base}/?reset=${made.token}`));
  }));

  r.get('/records/:id', wrap(async (req, res) => {
    const rec = BOOKING_ID.test(req.params.id) ? await store.get(req.params.id) : null;
    if (!rec) return sendHtml(res, auth.errorPage('That record was not found.'), 404);
    const o = await pageCtx(req, res);
    sendHtml(res, pages.recordPage(o, rec, await listUsers(repo)));
  }));
  r.post('/records/:id/lead', wrap(async (req, res) => {
    const id = req.params.id, to = `/admin/records/${encodeURIComponent(id)}`;
    if (!BOOKING_ID.test(id)) return res.status(404).type('text').send('Not found');
    const leadStatus = String(req.body.leadStatus || ''), assignedTo = normEmail(req.body.assignedTo);
    if (!LEAD_STATUSES.includes(leadStatus)) return back(res, to, 'err', 'Choose a valid lead status.');
    if (assignedTo && !(await findUserByEmail(repo, assignedTo))) return back(res, to, 'err', 'That admin does not exist.');
    if (!(await store.setLead(id, { leadStatus, assignedTo }))) return res.status(404).type('text').send('Not found');
    await audit(repo, 'lead_updated', { user: req.admin.user, detail: `${id} → ${leadStatus}${assignedTo ? ' · ' + assignedTo : ''}`, ...ctxOf(req) });
    back(res, to, 'ok', 'Saved.');
  }));
  r.post('/records/:id/note', wrap(async (req, res) => {
    const id = req.params.id, to = `/admin/records/${encodeURIComponent(id)}`;
    if (!BOOKING_ID.test(id)) return res.status(404).type('text').send('Not found');
    try {
      if (!(await store.addNote(id, { by: req.admin.user.email, text: req.body.text }))) return res.status(404).type('text').send('Not found');
    } catch (e) { return back(res, to, 'err', e.message); }
    back(res, to, 'ok', 'Note added.');
  }));

  // ---- WhatsApp ----
  r.get('/whatsapp', wrap(async (req, res) => {
    const o = await pageCtx(req, res), q = String(req.query.q || '').slice(0, 60);
    sendHtml(res, pages.whatsappListPage(o, await wa.listConversations(repo, q), q));
  }));
  r.get('/whatsapp/media/:mid', wrap(async (req, res) => {
    const m = await repo.getMessage(req.params.mid);
    if (!m?.media?.id) return res.status(404).type('text').send('Not found');
    try {
      const { buffer, mime } = await wa.fetchMedia(cfg, m.media.id);
      res.set({ 'Content-Type': mime, 'Content-Disposition': attachment(m.media.filename || `whatsapp-${m.type}`), 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'" }).send(buffer);
    } catch (e) { res.status(502).type('text').send(e.message); }
  }));
  r.get('/whatsapp/:id', wrap(async (req, res) => {
    const conv = await wa.getConversation(repo, req.params.id);
    if (!conv) return sendHtml(res, auth.errorPage('That conversation was not found.'), 404);
    await wa.markRead(repo, conv);
    const o = await pageCtx(req, res);
    sendHtml(res, pages.whatsappThreadPage(o, conv, await wa.getMessages(repo, conv), await listUsers(repo)));
  }));
  r.post('/whatsapp/:id/reply', wrap(async (req, res) => {
    const conv = await wa.getConversation(repo, req.params.id);
    if (!conv) return res.status(404).type('text').send('Not found');
    const to = `/admin/whatsapp/${conv.id}`;
    try { await wa.sendText(cfg, repo, conv, req.body.text, req.admin.user.email); } catch (e) { return back(res, to, 'err', e.message); }
    await audit(repo, 'whatsapp_reply', { user: req.admin.user, detail: `+${conv.waId}`, ...ctxOf(req) });
    back(res, to, 'ok', 'Message sent.');
  }));
  r.post('/whatsapp/:id/assign', wrap(async (req, res) => {
    const conv = await wa.getConversation(repo, req.params.id);
    if (!conv) return res.status(404).type('text').send('Not found');
    const email = normEmail(req.body.assignedTo);
    if (email && !(await findUserByEmail(repo, email))) return back(res, `/admin/whatsapp/${conv.id}`, 'err', 'That admin does not exist.');
    await wa.assignConversation(repo, conv, email);
    back(res, `/admin/whatsapp/${conv.id}`, 'ok', 'Saved.');
  }));

  // ---- files ----
  const uploader = multer({ storage: multer.memoryStorage(), limits: { fileSize: cfg.maxUploadMb * 1024 * 1024, files: 10, fields: 6, parts: 24 } }).array('files', 10);
  r.get('/files', wrap(async (req, res) => {
    const o = await pageCtx(req, res), q = String(req.query.q || '').slice(0, 80), category = String(req.query.category || '').slice(0, 40);
    sendHtml(res, pages.filesPage(o, await fileStore.listFiles(repo, { q, category }), await fileStore.listCategories(repo), { q, category, maxMb: cfg.maxUploadMb, allowed: fileStore.ALLOWED_EXTENSIONS }));
  }));
  r.post('/files', (req, res, next) => uploader(req, res, (err) => {
    if (!err) return next();
    back(res, '/admin/files', 'err', err.code === 'LIMIT_FILE_SIZE' ? `A file is larger than ${cfg.maxUploadMb} MB.` : 'The upload could not be read. Try fewer or smaller files.');
  }), wrap(async (req, res) => {
    const saved = [], problems = [];
    for (const f of req.files || []) {
      try { saved.push(await fileStore.saveFile(repo, storages, f, { category: req.body.category, user: req.admin.user })); } catch (e) { problems.push(e.message); }
    }
    if (saved.length) await audit(repo, 'file_uploaded', { user: req.admin.user, detail: saved.map((s) => s.name).join(', '), ...ctxOf(req) });
    if (saved.length && !problems.length) return back(res, '/admin/files', 'ok', `${saved.length} file${saved.length > 1 ? 's' : ''} uploaded.`);
    back(res, '/admin/files', saved.length ? 'ok' : 'err', `${saved.length ? saved.length + ' uploaded. ' : ''}${problems.join(' ') || 'Choose a file first.'}`);
  }));
  r.get('/files/:id/download', wrap(async (req, res) => {
    const f = await fileStore.getFile(repo, req.params.id);
    if (!f) return res.status(404).type('text').send('Not found');
    res.set({ 'Content-Type': f.mime, 'Content-Length': String(f.size), 'Content-Disposition': attachment(f.name), 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'" });
    let bytes;
    try { bytes = await fileStore.readFile(repo, storages, f); } catch (e) { log.error('could not read a stored file', { error: e, id: f.id }); return res.status(502).type('text').send('The file could not be read right now.'); }
    res.send(bytes);
  }));
  r.post('/files/:id/delete', wrap(async (req, res) => {
    const f = await fileStore.getFile(repo, req.params.id), me = req.admin.user;
    if (!f) return res.status(404).type('text').send('Not found');
    if (me.role !== 'owner' && f.uploadedBy !== me.email) return res.status(403).type('text').send('You can only delete your own files.');
    await fileStore.deleteFile(repo, storages, f);
    await audit(repo, 'file_deleted', { user: me, detail: f.name, ...ctxOf(req) });
    back(res, '/admin/files', 'ok', 'File deleted.');
  }));

  // ---- shop: orders ----
  r.get('/orders', wrap(async (req, res) => {
    const status = ORDER_STATUSES.includes(String(req.query.status)) ? String(req.query.status) : '';
    const o = await pageCtx(req, res);
    sendHtml(res, shopPages.ordersPage(o, await repo.adminListOrders({ status }), status));
  }));
  r.get('/orders/:id', wrap(async (req, res) => {
    const ord = /^ORD-[A-Z0-9]{6}$/.test(req.params.id) ? await repo.adminGetOrder(req.params.id) : null;
    if (!ord) return sendHtml(res, auth.errorPage('That order was not found.'), 404);
    sendHtml(res, shopPages.orderPage(await pageCtx(req, res), ord));
  }));
  r.post('/orders/:id/status', wrap(async (req, res) => {
    const id = req.params.id, to = `/admin/orders/${encodeURIComponent(id)}`, status = String(req.body.status || '');
    if (!/^ORD-[A-Z0-9]{6}$/.test(id)) return res.status(404).type('text').send('Not found');
    const out = await repo.setOrderStatus(id, status);
    if (out.error) return back(res, to, 'err', out.error);
    await audit(repo, 'order_status', { user: req.admin.user, detail: `${id}: ${out.prev} → ${status}`, ...ctxOf(req) });
    back(res, to, 'ok', 'Order updated.');
  }));

  // ---- shop: UPI payment verification ----
  r.get('/payments', wrap(async (req, res) => {
    const status = ['Pending Verification', 'Awaiting Payment', 'Verified', 'Rejected'].includes(String(req.query.status)) ? String(req.query.status) : '';
    const o = await pageCtx(req, res);
    sendHtml(res, shopPages.paymentsPage(o, await repo.adminListPayments({ status }), status));
  }));
  r.get('/payments/:id', wrap(async (req, res) => {
    const p = isUuid(req.params.id) ? await repo.adminGetPayment(req.params.id) : null;
    if (!p) return sendHtml(res, auth.errorPage('That payment was not found.'), 404);
    await repo.markReadByLink(`/admin/payments/${p.id}`);
    sendHtml(res, shopPages.paymentPage(await pageCtx(req, res), p));
  }));
  r.post('/payments/:id/verify', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(404).type('text').send('Not found');
    const to = `/admin/payments/${req.params.id}`;
    const p = await repo.adminGetPayment(req.params.id);
    if (!p) return res.status(404).type('text').send('Not found');
    if (!p.utr) return back(res, to, 'err', 'The customer has not given a UPI reference number yet. Reject it, or wait for them to submit it.');
    const out = await repo.verifyPayment(req.params.id, req.admin.user.email, String(req.body.note || '').trim().slice(0, 200));
    if (out.error) return back(res, to, 'err', out.error);
    await audit(repo, 'payment_verified', { user: req.admin.user, detail: `${p.kind === 'order' ? p.orderId : 'subscription ' + p.subscriptionId} · ₹${p.amount} · UTR ${p.utr}`, ...ctxOf(req) });
    back(res, to, 'ok', p.kind === 'order' ? 'Payment verified. The order is now confirmed.' : 'Payment verified. The subscription is now active.');
  }));
  r.post('/payments/:id/reject', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(404).type('text').send('Not found');
    const to = `/admin/payments/${req.params.id}`;
    const ok = await repo.rejectPayment(req.params.id, req.admin.user.email, String(req.body.note || '').trim().slice(0, 200));
    if (!ok) return back(res, to, 'err', 'This payment can no longer be rejected.');
    await audit(repo, 'payment_rejected', { user: req.admin.user, detail: req.params.id, ...ctxOf(req) });
    back(res, to, 'ok', 'Payment rejected.');
  }));

  // ---- shop: subscriptions ----
  r.get('/subscriptions', wrap(async (req, res) => {
    const status = ['Active', 'Pending', 'Expired', 'Cancelled'].includes(String(req.query.status)) ? String(req.query.status) : '';
    const o = await pageCtx(req, res);
    sendHtml(res, shopPages.subscriptionsPage(o, await repo.adminListSubscriptions({ status }), status, await repo.subscriptionCounts()));
  }));
  r.post('/subscriptions/:id/cancel', wrap(async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(404).type('text').send('Not found');
    const n = await repo.cancelSubscription(req.params.id);
    if (n) await audit(repo, 'subscription_cancelled', { user: req.admin.user, detail: req.params.id, ...ctxOf(req) });
    back(res, '/admin/subscriptions', n ? 'ok' : 'err', n ? 'Subscription cancelled.' : 'That subscription cannot be cancelled.');
  }));

  // ---- shop: services (add, edit, delete, prices) ----
  const parseService = (b) => {
    const t = (v, n) => String(v ?? '').trim().slice(0, n);
    const amount = Number(b.amount);
    const imageUrl = t(b.imageUrl, 500);
    const details = String(b.details || '').split(/\r?\n/).map((x) => x.trim().slice(0, 100)).filter(Boolean).slice(0, 8);
    const errors = [];
    if (t(b.name, 80).length < 2) errors.push('Enter the service name.');
    if (!['inside', 'outside'].includes(b.manager)) errors.push('Choose a section.');
    if (!Number.isInteger(amount) || amount < 0 || amount > 1000000) errors.push('The price must be a whole number of rupees.');
    if (imageUrl && !/^(https:\/\/[^\s"'<>]+|\/[A-Za-z0-9._~\/-]+)$/.test(imageUrl)) errors.push('The image address must start with https:// or /.');
    return { errors, data: { manager: b.manager, name: t(b.name, 80), short: t(b.short, 160), description: t(b.description, 600), details, amount, imageUrl, active: b.active === '1' } };
  };
  const svcImgUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 2, parts: 4 } }).single('picture');
  r.post('/services/:id/image', (req, res, next) => svcImgUpload(req, res, (err) => (err ? back(res, `/admin/services/${encodeURIComponent(req.params.id)}`, 'err', err.code === 'LIMIT_FILE_SIZE' ? 'The picture is larger than 2 MB.' : 'The upload could not be read.') : next())), wrap(async (req, res) => {
    const to = `/admin/services/${encodeURIComponent(req.params.id)}`;
    const f = req.file, mime = f && imageMime(f.buffer);
    if (!mime) return back(res, to, 'err', 'Upload a PNG, JPG or WebP picture.');
    if (!/^[a-z0-9-]{1,60}$/.test(req.params.id)) return res.status(404).type('text').send('Not found');
    const svc = await repo.saveServiceImage(req.params.id, mime, f.buffer);
    if (!svc) return res.status(404).type('text').send('Not found');
    await audit(repo, 'service_image_uploaded', { user: req.admin.user, detail: `${svc.id} · ${mime}, ${f.size} bytes`, ...ctxOf(req) });
    back(res, to, 'ok', 'Picture saved.');
  }));
  r.get('/services', wrap(async (req, res) => sendHtml(res, shopPages.servicesPage(await pageCtx(req, res), await repo.listServices({ all: true })))));
  const svcAddUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 12, parts: 16 } }).single('picture');
  r.post('/services', (req, res, next) => svcAddUpload(req, res, (err) => (err ? back(res, '/admin/services', 'err', err.code === 'LIMIT_FILE_SIZE' ? 'The picture is larger than 2 MB.' : 'The upload could not be read.') : next())), wrap(async (req, res) => {
    const { errors, data } = parseService(req.body);
    if (errors.length) return back(res, '/admin/services', 'err', errors.join(' '));
    const pic = req.file && req.file.size ? { mime: imageMime(req.file.buffer), buf: req.file.buffer } : null;
    if (pic && !pic.mime) return back(res, '/admin/services', 'err', 'Upload a PNG, JPG or WebP picture.');
    const base = data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'service';
    let svc = null;
    for (let i = 0; i < 6 && !svc; i++) {
      try { svc = await repo.createService({ ...data, id: i ? `${base}-${i + 1}` : base }); } catch (e) { if (e.code !== '23505') throw e; }
    }
    if (!svc) return back(res, '/admin/services', 'err', 'Could not create the service. Try a different name.');
    if (pic) await repo.saveServiceImage(svc.id, pic.mime, pic.buf);
    await audit(repo, 'service_created', { user: req.admin.user, detail: `${svc.id} · ₹${svc.amount}`, ...ctxOf(req) });
    back(res, '/admin/services', 'ok', `${svc.name} added.`);
  }));
  r.get('/services/:id', wrap(async (req, res) => {
    const svc = await repo.getService(req.params.id);
    if (!svc) return sendHtml(res, auth.errorPage('That service was not found.'), 404);
    sendHtml(res, shopPages.serviceEditPage(await pageCtx(req, res), svc));
  }));
  r.post('/services/:id', wrap(async (req, res) => {
    const to = `/admin/services/${encodeURIComponent(req.params.id)}`;
    const { errors, data } = parseService(req.body);
    if (errors.length) return back(res, to, 'err', errors.join(' '));
    const svc = await repo.updateService(req.params.id, data);
    if (!svc) return res.status(404).type('text').send('Not found');
    await audit(repo, 'service_updated', { user: req.admin.user, detail: `${svc.id} · ₹${svc.amount}${svc.active ? '' : ' · hidden'}`, ...ctxOf(req) });
    back(res, to, 'ok', 'Service saved.');
  }));
  r.post('/services/:id/delete', wrap(async (req, res) => {
    const n = await repo.deleteService(req.params.id);
    if (n) await audit(repo, 'service_deleted', { user: req.admin.user, detail: req.params.id, ...ctxOf(req) });
    back(res, '/admin/services', n ? 'ok' : 'err', n ? 'Service deleted.' : 'Service not found.');
  }));

  // ---- shop: plan prices and UPI payment settings (only an owner can change where the money goes) ----
  const qrUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 2, parts: 4 } }).single('qr');
  const imageMime = (b) => (b.length > 12 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG' ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null);
  r.get('/shop-settings', wrap(async (req, res) => {
    sendHtml(res, shopPages.shopSettingsPage(await pageCtx(req, res), { plans: await repo.listPlans(), pay: await repo.getPaymentSettings(), isOwner: req.admin.user.role === 'owner' }));
  }));
  r.get('/shop-settings/qr', wrap(async (req, res) => {
    const qr = await repo.getQr();
    if (!qr) return res.status(404).type('text').send('No QR code uploaded.');
    res.set({ 'Content-Type': qr.mime, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'" }).send(qr.data);
  }));
  r.post('/shop-settings/plans/:plan', wrap(async (req, res) => {
    const plan = req.params.plan, price = Number(req.body.price);
    if (!['weekly', 'monthly'].includes(plan)) return res.status(404).type('text').send('Not found');
    if (!Number.isInteger(price) || price < 0 || price > 1000000) return back(res, '/admin/shop-settings', 'err', 'The price must be a whole number of rupees.');
    await repo.updatePlan(plan, { price, active: req.body.active === '1' });
    await audit(repo, 'plan_updated', { user: req.admin.user, detail: `${plan} · ₹${price}${req.body.active === '1' ? '' : ' · off'}`, ...ctxOf(req) });
    back(res, '/admin/shop-settings', 'ok', 'Plan saved.');
  }));
  r.post('/shop-settings/upi', owner, wrap(async (req, res) => {
    const name = String(req.body.payeeName || '').trim().slice(0, 80), upi = String(req.body.upiId || '').trim().slice(0, 80);
    if (upi && !/^[\w.\-]{2,}@[A-Za-z][A-Za-z0-9.\-]{1,}$/.test(upi)) return back(res, '/admin/shop-settings', 'err', 'That does not look like a UPI ID (for example name@bank).');
    await repo.savePaymentInfo(name, upi, req.admin.user.email);
    await audit(repo, 'payment_settings_updated', { user: req.admin.user, detail: 'payee name / UPI ID', ...ctxOf(req) });
    back(res, '/admin/shop-settings', 'ok', 'Saved.');
  }));
  r.post('/shop-settings/qr', owner, (req, res, next) => qrUpload(req, res, (err) => (err ? back(res, '/admin/shop-settings', 'err', err.code === 'LIMIT_FILE_SIZE' ? 'The image is larger than 2 MB.' : 'The upload could not be read.') : next())), wrap(async (req, res) => {
    const f = req.file;
    const mime = f && imageMime(f.buffer);
    if (!mime) return back(res, '/admin/shop-settings', 'err', 'Upload a PNG, JPG or WebP image.');
    await repo.saveQr(mime, f.buffer, req.admin.user.email);
    await audit(repo, 'payment_qr_replaced', { user: req.admin.user, detail: `${mime}, ${f.size} bytes`, ...ctxOf(req) });
    back(res, '/admin/shop-settings', 'ok', 'QR code saved. Scan it once yourself to be sure it is your account.');
  }));

  // ---- notifications ----
  r.get('/notifications', wrap(async (req, res) => {
    const o = await pageCtx(req, res);
    sendHtml(res, pages.notificationsPage(o, await repo.listNotifications(100)));
  }));
  r.post('/notifications/read', wrap(async (req, res) => {
    if (req.body.all) await repo.markAllNotificationsRead();
    else if (isUuid(String(req.body.id))) await repo.markNotificationRead(String(req.body.id));
    res.redirect(303, '/admin/notifications');
  }));

  // ---- settings ----
  r.get('/settings', wrap(async (req, res) => {
    const o = await pageCtx(req, res), me = req.admin.user;
    const isOwner = me.role === 'owner';
    sendHtml(res, pages.settingsPage(o, {
      me, cfg, users: isOwner ? await listUsers(repo) : [], sessions: await countUserSessions(repo, me.id),
      audit: isOwner ? await repo.recentAudit(15) : [],
      baseUrl: cfg.publicBaseUrl || `${req.protocol}://${req.get('host')}`,
      integrations: { waWebhook: Boolean(cfg.whatsapp.verifyToken && cfg.whatsapp.appSecret), waSend: wa.configured(cfg), smtp: mailer.configured },
    }));
  }));
  r.post('/settings/password', wrap(async (req, res) => {
    const me = req.admin.user, cur = String(req.body.current || ''), pw = String(req.body.password || ''), conf = String(req.body.confirm || '');
    const fresh = await findUserById(repo, me.id);
    if (!(await verifyPassword(cur, fresh.passwordHash))) { await audit(repo, 'password_change_failed', { user: me, ...ctxOf(req) }); return back(res, '/admin/settings', 'err', 'Your current password is not right.'); }
    const problem = passwordProblem(pw, me.email) || (pw !== conf ? 'The two new passwords do not match.' : null);
    if (problem) return back(res, '/admin/settings', 'err', problem);
    await setPassword(repo, me.id, pw);
    await destroyUserSessions(repo, me.id, req.admin.sessionId); // every other device is signed out
    await audit(repo, 'password_changed', { user: me, ...ctxOf(req) });
    back(res, '/admin/settings', 'ok', 'Password changed. Your other devices were signed out.');
  }));
  r.post('/settings/signout-all', wrap(async (req, res) => {
    await destroyUserSessions(repo, req.admin.user.id, req.admin.sessionId);
    await audit(repo, 'signout_all', { user: req.admin.user, ...ctxOf(req) });
    back(res, '/admin/settings', 'ok', 'Signed out of all other devices.');
  }));
  r.post('/settings/users', owner, wrap(async (req, res) => {
    const email = normEmail(req.body.email), pw = String(req.body.password || ''), role = ROLES.includes(req.body.role) ? req.body.role : 'admin';
    const problem = !validEmail(email) ? 'Enter a valid email address.' : passwordProblem(pw, email);
    if (problem) return back(res, '/admin/settings', 'err', problem);
    if (await findUserByEmail(repo, email)) return back(res, '/admin/settings', 'err', 'An admin with that email already exists.');
    await createUser(repo, { email, name: req.body.name, role, password: pw });
    await audit(repo, 'user_created', { user: req.admin.user, detail: `${email} (${role})`, ...ctxOf(req) });
    back(res, '/admin/settings', 'ok', `Admin ${email} created.`);
  }));
  r.post('/settings/users/:uid/:action', owner, wrap(async (req, res) => {
    const target = await findUserById(repo, req.params.uid);
    if (!target) return res.status(404).type('text').send('Not found');
    if (String(target.id) === String(req.admin.user.id)) return back(res, '/admin/settings', 'err', 'You cannot change your own account here.');
    const a = req.params.action;
    if (a === 'disable') { await setDisabled(repo, target.id, true); await destroyUserSessions(repo, target.id); }
    else if (a === 'enable') await setDisabled(repo, target.id, false);
    else if (a === 'unlock') await unlock(repo, target.id);
    else return res.status(404).type('text').send('Not found');
    await audit(repo, `user_${a}`, { user: req.admin.user, detail: target.email, ...ctxOf(req) });
    back(res, '/admin/settings', 'ok', `Done: ${a} ${target.email}.`);
  }));

  r.use((req, res) => sendHtml(res, auth.errorPage('That page was not found.'), 404));
  r.use((err, req, res, _next) => {
    log.error('admin error', { path: req.path, error: err });
    sendHtml(res, auth.errorPage('Something went wrong. Please try again.'), 500);
  });
  return r;
}
