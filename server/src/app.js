// The Express application: public website API, webhooks, the admin area and the built website.
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getCatalog, createBooking, pay, createRequest } from './core.js';
import { paymentMode } from './razorpay.js';
import { startOrder, verifyPayment, handleWebhook } from './razorpayFlow.js';
import { securityHeaders, httpsRedirect, corsFor, rateLimit, sendHtml, originGuard, parseCookies } from './security.js';
import { validateSignup, signUp, authenticateCustomer, requestCustomerReset, findCustomerReset, finishCustomerReset, createCustomerSession, readCustomerSession, destroyCustomerSession, publicCustomer, SESSION_DAYS } from './auth/customers.js';
import { normEmail, validEmail } from './auth/users.js';
import { createAdminRouter } from './admin/router.js';
import { createShopRouter } from './shop.js';
import { CONVENIENCE_FEE, managers } from './services.js';
import { databaseMissingPage } from './admin/authPages.js';
import { verifyChallenge, signatureValid, ingest } from './whatsapp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp({ cfg, log, repo, store, mailer, storages, env = process.env }) {
  const app = express();
  app.disable('x-powered-by');
  if (cfg.trustProxy) { const n = Number(cfg.trustProxy); app.set('trust proxy', Number.isFinite(n) && n > 0 ? n : true); }
  const keep = (booking) => store.save(booking).catch((err) => log.error('could not save booking', { error: err, id: booking?.bookingId }));
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // Health check for your host / uptime monitor (no secrets, no HTTPS redirect).
  app.get('/healthz', async (_req, res) => {
    let dbOk = null;
    if (repo) { try { dbOk = await repo.ping(); } catch { dbOk = false; } }
    res.status(dbOk === false ? 503 : 200).json({ ok: dbOk !== false, database: dbOk === null ? 'not used' : dbOk ? 'up' : 'down' });
  });

  app.use(httpsRedirect(cfg));
  app.use(securityHeaders(cfg));

  // Optional dedicated admin address (ADMIN_HOST): opening it shows the admin sign-in straight away.
  if (cfg.adminHost) {
    app.use((req, res, next) => {
      if (req.hostname.toLowerCase() === cfg.adminHost && !/^\/(admin|api|healthz)(\/|$)/.test(req.path)) return res.redirect(302, '/admin');
      next();
    });
  }

  app.use((req, res, next) => {
    const t = Date.now();
    res.on('finish', () => {
      if (/\.(js|css|png|jpg|svg|ico|woff2?)$/.test(req.path) || req.path === '/healthz') return;
      log.info('request', { method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - t, ip: req.ip });
    });
    next();
  });

  app.use('/api', corsFor(cfg));

  // ---- webhooks (need the raw body so the signature can be checked) ----
  app.post('/api/razorpay/webhook', express.raw({ type: '*/*', limit: '200kb' }), wrap(async (req, res) => {
    const { status, data } = await handleWebhook(env, store, req.body, req.get('X-Razorpay-Signature'));
    res.status(status).json(data);
  }));
  app.get('/api/whatsapp/webhook', (req, res) => {
    const challenge = verifyChallenge(cfg, req.query);
    if (challenge === null) return res.sendStatus(403);
    res.type('text').send(challenge);
  });
  app.post('/api/whatsapp/webhook', express.raw({ type: '*/*', limit: '1mb' }), wrap(async (req, res) => {
    if (!repo || !cfg.whatsapp.appSecret) return res.status(503).json({ message: 'WhatsApp webhook is not set up.' });
    if (!signatureValid(req.body, req.get('x-hub-signature-256'), cfg.whatsapp.appSecret)) return res.sendStatus(403);
    let payload;
    try { payload = JSON.parse(req.body.toString('utf8')); } catch { return res.sendStatus(400); }
    const r = await ingest(repo, payload);
    if (r.messages || r.statuses) log.info('whatsapp webhook', r);
    res.sendStatus(200); // anything else would make Meta resend; saving is safe to repeat
  }));

  // ---- public website API ----
  app.use(express.json({ limit: '50kb' }));
  const limit = rateLimit({ windowMs: 10 * 60e3, max: 60 });
  // With a database the catalogue is the admin-managed services table (the shop is on); without one it is the built-in list.
  // Pictures uploaded from the admin Services page. Public on purpose: they are shown on the website cards.
  app.get('/api/service-image/:id', wrap(async (req, res) => {
    const img = repo && /^[a-z0-9-]{1,60}$/.test(req.params.id) ? await repo.getServiceImage(req.params.id) : null;
    if (!img) return res.status(404).type('text').send('Not found');
    res.set({ 'Content-Type': img.mime, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'", 'Cache-Control': 'public, max-age=300', 'Cross-Origin-Resource-Policy': 'cross-origin' }).send(img.data);
  }));
  app.get('/api/services', wrap(async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!repo) return res.json({ ...getCatalog(), paymentMode: paymentMode(env), shop: false });
    const services = (await repo.listServices()).map((s) => ({ id: s.id, manager: s.manager, name: s.name, short: s.short, description: s.description, details: s.details, amount: s.amount, imageUrl: s.imageUrl }));
    res.json({ managers, services, convenienceFee: CONVENIENCE_FEE, paymentMode: paymentMode(env), shop: true });
  }));

  // ---- customer accounts: sign up, log in, who am I, log out ----
  // Customers need the database. Without one, `enabled` is false and the website lets people book as guests, as before.
  const CUSTOMER_COOKIE = cfg.prod ? '__Host-hp_customer' : 'hp_customer';
  const cookieOpts = (req) => ({ httpOnly: true, secure: cfg.prod || req.secure, sameSite: 'lax', path: '/' });
  const customerFrom = async (req) => {
    if (!repo) return null;
    let id;
    try { id = parseCookies(req.headers.cookie)[CUSTOMER_COOKIE]; } catch { return null; }
    return id ? readCustomerSession(repo, id) : null;
  };
  const startSession = async (req, res, customer) => {
    const id = await createCustomerSession(repo, customer, { ip: req.ip, ua: req.get('user-agent') });
    res.cookie(CUSTOMER_COOKIE, id, { ...cookieOpts(req), maxAge: SESSION_DAYS * 86400e3 });
  };
  const needDb = (_req, res, next) => (repo ? next() : res.status(503).json({ message: 'Accounts are not available right now.' }));
  const authLimit = rateLimit({ windowMs: 10 * 60e3, max: cfg.loginRateMax });

  app.get('/api/auth/me', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ enabled: Boolean(repo), user: publicCustomer(await customerFrom(req)) });
  }));
  app.post('/api/auth/signup', needDb, originGuard, authLimit, wrap(async (req, res) => {
    const { valid, errors, data } = validateSignup(req.body);
    if (!valid) return res.status(422).json({ message: 'Please fix the highlighted fields.', errors });
    const r = await signUp(repo, data);
    if (r.exists) return res.status(409).json({ code: 'exists', message: 'An account with this email already exists. Please log in.', errors: { email: 'This email already has an account.' } });
    await startSession(req, res, r.customer); // signed in straight away
    log.info('customer signed up', { id: r.customer.id });
    res.status(201).json({ user: publicCustomer(r.customer) });
  }));
  app.post('/api/auth/login', needDb, originGuard, authLimit, wrap(async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email : '';
    const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : '';
    const r = await authenticateCustomer(repo, email, password);
    if (!r.customer) {
      return res.status(r.reason === 'locked' ? 429 : 401).json({ message: r.reason === 'locked' ? 'Too many wrong attempts. Please try again in 15 minutes.' : 'Wrong email or password.' });
    }
    await startSession(req, res, r.customer);
    res.json({ user: publicCustomer(r.customer) });
  }));
  // ---- forgot / reset password ----
  // With email set up (SMTP), the customer gets a link by email. Without it, the request becomes a notification in admin and
  // staff send a reset link from the Customers page (for example on WhatsApp). The answer is the same whether or not the email has an account.
  const forgotLimit = rateLimit({ windowMs: 60 * 60e3, max: 6, message: 'Too many requests. Please try again in an hour.' });
  const resetLimit = rateLimit({ windowMs: 60 * 60e3, max: 20, message: 'Too many attempts. Please try again in an hour.' });
  app.post('/api/auth/forgot', needDb, originGuard, forgotLimit, wrap(async (req, res) => {
    const email = normEmail(typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 120) : '');
    if (!validEmail(email)) return res.status(422).json({ message: 'Enter a valid email address.', errors: { email: 'Enter a valid email address.' } });
    if (mailer?.configured) {
      const r = await requestCustomerReset(repo, email);
      if (r) {
        const base = cfg.publicBaseUrl || `${req.protocol}://${req.get('host')}`;
        mailer.send({ to: r.customer.email, subject: 'Reset your Helppora password', text: `Hello ${r.customer.name},\n\nSomeone asked to reset the password for your Helppora account.\n\nOpen this link within 30 minutes (it works once):\n${base}/?reset=${r.token}\n\nIf this was not you, ignore this email: your password stays the same.` })
          .catch((e) => log.error('customer reset email failed', { error: e }));
      }
    } else {
      const c = await repo.customerByEmail(email);
      if (c && !c.disabled) {
        const link = `/admin/customers?q=${encodeURIComponent(c.email)}`;
        if (!(await repo.hasUnreadFor(link))) await repo.addNotification({ type: 'password_reset', title: `Password reset asked: ${c.name}`, body: `${c.mobile} · ${c.email}. Open Customers and press "Reset link".`, link });
      }
    }
    res.json({ ok: true, delivery: mailer?.configured ? 'email' : 'manual' });
  }));
  app.post('/api/auth/reset/check', needDb, originGuard, resetLimit, wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ valid: Boolean(await findCustomerReset(repo, req.body?.token)) });
  }));
  app.post('/api/auth/reset', needDb, originGuard, resetLimit, wrap(async (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const r = await finishCustomerReset(repo, req.body?.token, password);
    if (r.reason === 'weak') return res.status(422).json({ message: r.message, errors: { password: r.message } });
    if (!r.customer) return res.status(400).json({ code: 'invalid', message: 'This link has expired or was already used. Please ask for a new one.' });
    await startSession(req, res, r.customer); // signed in with the new password
    log.info('customer password reset', { id: r.customer.id });
    res.json({ user: publicCustomer(r.customer) });
  }));
  app.post('/api/auth/logout', needDb, originGuard, wrap(async (req, res) => {
    let id;
    try { id = parseCookies(req.headers.cookie)[CUSTOMER_COOKIE]; } catch { /* no usable cookie */ }
    if (id) await destroyCustomerSession(repo, id);
    res.clearCookie(CUSTOMER_COOKIE, cookieOpts(req));
    res.json({ ok: true });
  }));

  app.post('/api/bookings', limit, wrap(async (req, res) => {
    // With accounts switched on, booking a service needs a signed-in customer; their email is saved on the booking.
    const customer = await customerFrom(req);
    if (repo && !customer) return res.status(401).json({ code: 'login_required', message: 'Please sign up or log in to book a service.' });
    const { status, data } = createBooking(req.body, { email: customer?.email });
    if (status === 201) await keep(data);
    res.status(status).json(data);
  }));
  app.post('/api/payments/razorpay/order', limit, wrap(async (req, res) => { const r = await startOrder(env, store, req.body); res.status(r.status).json(r.data); }));
  app.post('/api/payments/razorpay/verify', limit, wrap(async (req, res) => { const r = await verifyPayment(env, store, req.body); res.status(r.status).json(r.data); }));
  app.post('/api/payments/mock', limit, wrap(async (req, res) => {
    if (paymentMode(env) === 'razorpay') return res.status(403).json({ message: 'Demo payment is switched off.' });
    const { status, data } = await pay(req.body);
    if (data.booking) await keep(data.booking);
    res.status(status).json(data);
  }));
  app.post('/api/requests', limit, wrap(async (req, res) => {
    const { status, data } = createRequest(req.body);
    if (status === 201) { await keep(data); return res.status(201).json({ id: data.bookingId }); }
    res.status(status).json(data);
  }));

  // ---- shop: plans, cart, orders, subscriptions, UPI payment claims (customers only) ----
  if (repo) {
    const shop = createShopRouter({ repo, log, customerFrom });
    app.use('/api', (req, res, next) => (/^\/(plans|cart|orders|subscriptions|payments)(\/|$)/.test(req.path) ? shop(req, res, next) : next()));
  }

  // ---- admin ----
  if (repo) app.use('/admin', createAdminRouter({ repo, cfg, log, store, mailer, storages }));
  else app.use('/admin', (_req, res) => sendHtml(res, databaseMissingPage(), 503));

  // ---- the website itself (single-server production run) ----
  const dist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/(api|admin)(\/|$)).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use('/api', (_req, res) => res.status(404).json({ message: 'Not found.' }));
  app.use((err, req, res, _next) => {
    log.error('request failed', { method: req.method, path: req.path, error: err });
    if (res.headersSent) return;
    if (err?.type === 'entity.too.large') return res.status(413).json({ message: 'That request is too large.' });
    if (err instanceof SyntaxError) return res.status(400).json({ message: 'That request could not be read.' });
    res.status(500).json({ message: 'Something went wrong. Please try again.' }); // details stay in the log, never sent to the browser
  });
  return app;
}
