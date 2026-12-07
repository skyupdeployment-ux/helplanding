// Customer-facing shop API: cart, checkout, subscriptions and the UPI payment claim.
// Every route except the plans list needs a signed-in customer, and every query is filtered by that customer's id.
import express from 'express';
import { originGuard, rateLimit } from './security.js';
import { CONVENIENCE_FEE } from './services.js';
import { MAX_QTY } from './shopRepo.js';
import { isUuid } from './repo.js';

const SERVICE_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export const cartView = (lines) => {
  const items = lines.map((l) => ({ serviceId: l.serviceId, name: l.name, unitPrice: l.amount, imageUrl: l.imageUrl || '', manager: l.manager, quantity: l.quantity, lineTotal: l.amount * l.quantity }));
  const subtotal = items.reduce((n, i) => n + i.lineTotal, 0);
  return { items, count: items.reduce((n, i) => n + i.quantity, 0), subtotal, convenienceFee: items.length ? CONVENIENCE_FEE : 0, total: items.length ? subtotal + CONVENIENCE_FEE : 0 };
};

export function validateCheckout(body = {}, customer = {}) {
  const name = str(body.name, 100) || customer.name || '';
  const mobile = (str(body.mobile, 20) || customer.mobile || '').replace(/[\s-]/g, '');
  const location = str(body.location, 300) || customer.location || '';
  const notes = str(body.notes, 500);
  const errors = {};
  if (name.length < 2) errors.name = 'Enter your full name.';
  if (!/^[6-9]\d{9}$/.test(mobile)) errors.mobile = 'Enter a valid 10-digit mobile number.';
  if (location.length < 3) errors.location = 'Enter the address where you need the service.';
  return { errors, valid: !Object.keys(errors).length, data: { name, mobile, location, notes } };
}

// UPI reference numbers (UTR) are normally 12 digits; some apps show a longer alphanumeric transaction id.
export const cleanUtr = (v) => {
  const u = str(v, 40).replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9]{10,30}$/.test(u) ? u : null;
};

export function createShopRouter({ repo, log, customerFrom }) {
  const r = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const cartLimit = rateLimit({ windowMs: 60e3, max: 120 });
  const checkoutLimit = rateLimit({ windowMs: 10 * 60e3, max: 30 });
  const claimLimit = rateLimit({ windowMs: 10 * 60e3, max: 20 });

  r.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  r.use(originGuard);

  // Plans are public (shown before login). A plan without a price is listed as unavailable.
  r.get('/plans', wrap(async (_req, res) => {
    const plans = await repo.listPlans();
    res.json({ plans: plans.map((p) => ({ plan: p.plan, label: p.label, durationDays: p.durationDays, price: p.price, available: p.active && p.price > 0 })) });
  }));

  // ---- everything below needs a signed-in customer ----
  r.use(wrap(async (req, res, next) => {
    const customer = await customerFrom(req);
    if (!customer) return res.status(401).json({ code: 'login_required', message: 'Please log in to continue.' });
    req.customer = customer;
    next();
  }));

  const sendCart = async (req, res, status = 200) => res.status(status).json(cartView(await repo.getCart(req.customer.id)));

  r.get('/cart', wrap((req, res) => sendCart(req, res)));
  r.post('/cart/items', cartLimit, wrap(async (req, res) => {
    const id = str(req.body?.serviceId, 60);
    if (!SERVICE_ID.test(id)) return res.status(422).json({ message: 'Unknown service.' });
    if (!(await repo.addToCart(req.customer.id, id, 1))) return res.status(404).json({ message: 'That service is not available.' });
    await sendCart(req, res, 201);
  }));
  r.put('/cart/items/:serviceId', cartLimit, wrap(async (req, res) => {
    const q = Number(req.body?.quantity);
    if (!Number.isInteger(q) || q < 0 || q > MAX_QTY) return res.status(422).json({ message: `Quantity must be between 1 and ${MAX_QTY}.` });
    if (!SERVICE_ID.test(req.params.serviceId)) return res.status(404).json({ message: 'Not in your cart.' });
    if (!(await repo.setCartQuantity(req.customer.id, req.params.serviceId, q))) return res.status(404).json({ message: 'That service is not in your cart.' });
    await sendCart(req, res);
  }));
  r.delete('/cart/items/:serviceId', cartLimit, wrap(async (req, res) => {
    if (SERVICE_ID.test(req.params.serviceId)) await repo.removeFromCart(req.customer.id, req.params.serviceId);
    await sendCart(req, res);
  }));
  // After logging in, the browser sends what a guest had put in the cart; it is added to the saved cart.
  r.post('/cart/merge', cartLimit, wrap(async (req, res) => {
    const list = Array.isArray(req.body?.items) ? req.body.items.slice(0, 30) : [];
    for (const it of list) {
      const id = str(it?.serviceId, 60), q = Number(it?.quantity);
      if (SERVICE_ID.test(id) && Number.isInteger(q) && q > 0) await repo.addToCart(req.customer.id, id, Math.min(q, MAX_QTY));
    }
    await sendCart(req, res);
  }));

  // ---- checkout ----
  r.post('/orders', checkoutLimit, wrap(async (req, res) => {
    const { valid, errors, data } = validateCheckout(req.body, req.customer);
    if (!valid) return res.status(422).json({ message: 'Please fix the highlighted fields.', errors });
    const o = await repo.createOrderFromCart(req.customer.id, data, CONVENIENCE_FEE);
    if (!o) return res.status(409).json({ code: 'empty_cart', message: 'Your cart is empty.' });
    log.info('order created', { orderId: o.orderId, total: o.total });
    res.status(201).json(o);
  }));
  r.get('/orders', wrap(async (req, res) => res.json({ orders: await repo.listOrdersForCustomer(req.customer.id) })));
  r.get('/orders/:id', wrap(async (req, res) => {
    const o = /^ORD-[A-Z0-9]{6}$/.test(req.params.id) ? await repo.getOrderForCustomer(req.customer.id, req.params.id) : null;
    if (!o) return res.status(404).json({ message: 'Order not found.' });
    res.json(o);
  }));

  // ---- subscriptions ----
  r.post('/subscriptions', checkoutLimit, wrap(async (req, res) => {
    const plan = str(req.body?.plan, 20);
    if (plan !== 'weekly' && plan !== 'monthly') return res.status(422).json({ message: 'Choose the weekly or monthly plan.' });
    const out = await repo.createSubscription(req.customer.id, plan);
    if (out.error) return res.status(409).json({ message: out.error });
    res.status(201).json(out);
  }));
  r.get('/subscriptions', wrap(async (req, res) => {
    const subs = await repo.mySubscriptions(req.customer.id);
    res.json({ subscriptions: subs, active: subs.find((s) => s.status === 'Active') || null });
  }));

  // ---- UPI QR payment ----
  r.get('/payments/info', wrap(async (_req, res) => {
    const s = await repo.getPaymentSettings();
    res.json({ payeeName: s.payeeName, upiId: s.upiId, hasQr: Boolean(s.hasQr) });
  }));
  r.get('/payments/qr', wrap(async (_req, res) => {
    const qr = await repo.getQr();
    if (!qr) return res.status(404).json({ message: 'The payment QR code has not been set up yet.' });
    res.set({ 'Content-Type': qr.mime, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'" }).send(qr.data);
  }));
  // "I have paid": records the reference number and queues the payment for an admin. It never marks anything as paid.
  r.post('/payments/:id/claim', claimLimit, wrap(async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(404).json({ message: 'Payment not found.' });
    const utr = cleanUtr(req.body?.utr);
    if (!utr) return res.status(422).json({ message: 'Enter the UPI reference number (UTR) from your payment app: 12 digits.', errors: { utr: 'Enter the 12-digit UPI reference number.' } });
    const p = await repo.getPaymentForCustomer(req.customer.id, req.params.id);
    if (!p) return res.status(404).json({ message: 'Payment not found.' });
    if (p.status === 'Verified') return res.status(409).json({ message: 'This payment is already verified.' });
    if (p.status === 'Pending Verification') return res.status(409).json({ message: 'We already have your payment details. Helppora will verify them shortly.' });
    const done = await repo.claimPayment(req.customer.id, p.id, utr);
    if (done?.duplicateUtr) return res.status(409).json({ message: 'That reference number was already used for another payment. Please check it.', errors: { utr: 'This reference number is already in use.' } });
    if (!done) return res.status(409).json({ message: 'This payment can no longer be updated.' });
    await repo.addNotification({ type: 'payment_claimed', title: `UPI payment to verify: ₹${p.amount}`, body: `${p.kind === 'order' ? p.orderId : 'Subscription'} · UTR ${utr}`, link: `/admin/payments/${p.id}` });
    res.json({ status: done.status, message: 'Thank you. We will confirm your payment after checking it.' });
  }));

  r.use((_req, res) => res.status(404).json({ message: 'Not found.' }));
  return r;
}
