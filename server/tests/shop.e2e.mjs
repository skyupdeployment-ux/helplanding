// End-to-end check of the shop against a RUNNING server and a REAL database (it creates its own test customers).
//   BASE=http://localhost:5055 ADMIN_EMAIL=... ADMIN_PASSWORD=... QR_FILE=/path/to/qr.png node tests/shop.e2e.mjs
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:5000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL, ADMIN_PASSWORD = process.env.ADMIN_PASSWORD, QR_FILE = process.env.QR_FILE;
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`); };

class Client {
  jar = {};
  async req(path, { method = 'GET', json, form, raw, headers = {} } = {}) {
    const h = { ...headers, cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    let body;
    if (json !== undefined) { h['content-type'] = 'application/json'; body = JSON.stringify(json); }
    if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
    if (raw) body = raw;
    const res = await fetch(BASE + path, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c)) delete this.jar[k]; else this.jar[k] = v; }
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch { /* html */ }
    return { status: res.status, data, text, headers: res.headers };
  }
}
const tag = Date.now().toString().slice(-7);
const utr = (n) => `${n}${tag}${String(Math.floor(Math.random() * 1e4)).padStart(4, '0')}`.slice(0, 12).padEnd(12, '0'); // a fresh 12-digit reference each run (the database refuses a repeated one)
const signup = async (n) => { const c = new Client(); const r = await c.req('/api/auth/signup', { method: 'POST', json: { name: `Test Cust ${n}`, email: `cust${n}.${tag}@example.com`, mobile: '9876543210', location: '12 Test Street, Bengaluru', password: 'a-long-test-password-1' } }); if (r.status !== 201) throw new Error('signup failed ' + r.text); return c; };

const UTR1 = utr(3);
const A = await signup('a'), B = await signup('b'), anon = new Client();
const admin = new Client();

// ---- admin login / protection ----
if (process.env.DATABASE_URL) { const { default: pg0 } = await import('pg'); const d = new pg0.Client({ connectionString: process.env.DATABASE_URL, ssl: false }); await d.connect(); await d.query('update payment_settings set qr_data = null, qr_mime = null'); await d.end(); }
let r = await anon.req('/admin/orders');
ok(r.status === 302 && r.headers.get('location').startsWith('/admin/login'), 'anonymous visit to /admin/orders is redirected to login', r.status);
for (const p of ['/admin', '/admin/payments', '/admin/subscriptions', '/admin/services', '/admin/shop-settings', '/admin/shop-settings/qr', '/admin/customers']) {
  r = await anon.req(p); ok(r.status === 302, `anonymous ${p} is blocked`, r.status);
}
r = await anon.req('/admin/payments/00000000-0000-0000-0000-000000000000/verify', { method: 'POST', form: {} }); ok(r.status === 401, 'anonymous POST verify is refused (401)', r.status);
r = await A.req('/admin/orders'); ok(r.status === 302, 'a signed-in CUSTOMER cannot open admin pages', r.status);
r = await A.req('/admin/payments/00000000-0000-0000-0000-000000000000/verify', { method: 'POST', form: {} }); ok(r.status === 401, 'a customer cannot POST admin verify', r.status);
r = await admin.req('/admin/login', { method: 'POST', form: { email: ADMIN_EMAIL, password: 'wrong-password-123' } }); ok(r.status === 401, 'wrong admin password is rejected', r.status);
r = await admin.req('/admin/login', { method: 'POST', form: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } }); ok(r.status === 303 && r.headers.get('location') === '/admin', 'admin login redirects to dashboard', `${r.status} ${r.headers.get('location')}`);
r = await admin.req('/admin'); ok(r.status === 200 && /UPI payments to verify/.test(r.text), 'admin dashboard shows shop cards', r.status);

// ---- admin setup: plan prices, QR, services ----
r = await admin.req('/admin/shop-settings/plans/weekly', { method: 'POST', form: { price: '199', active: '1' } }); ok(r.status === 303, 'admin sets weekly price', r.status);
r = await admin.req('/admin/shop-settings/plans/monthly', { method: 'POST', form: { price: '699', active: '1' } }); ok(r.status === 303, 'admin sets monthly price', r.status);
r = await admin.req('/admin/shop-settings/plans/weekly', { method: 'POST', form: { price: '-5', active: '1' } }); const flash = decodeURIComponent(admin.jar.hp_flash || ''); ok(/whole number/.test(flash), 'negative plan price rejected', flash);
r = await admin.req('/api/plans'); // admin has no customer cookie, still public
ok(r.data.plans.find((p) => p.plan === 'weekly').price === 199 && r.data.plans.find((p) => p.plan === 'monthly').available, 'public plans show admin prices');
r = await A.req('/api/payments/qr'); ok(r.status === 404, 'QR 404 before upload', r.status);
if (QR_FILE) {
  const png = fs.readFileSync(QR_FILE), boundary = '----t' + tag;
  const mp = (name, filename, type, data) => Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`), data, Buffer.from(`\r\n--${boundary}--\r\n`)]);
  r = await admin.req('/admin/shop-settings/qr', { method: 'POST', raw: mp('qr', 'x.png', 'image/png', Buffer.from('<html>not an image</html>')), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } });
  ok(/Upload a PNG/.test(decodeURIComponent(admin.jar.hp_flash || '')), 'non-image upload as QR is rejected');
  r = await admin.req('/admin/shop-settings/qr', { method: 'POST', raw: mp('qr', 'qr.png', 'image/png', png), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } });
  ok(r.status === 303 && /QR code saved/.test(decodeURIComponent(admin.jar.hp_flash || '')), 'admin uploads QR image', decodeURIComponent(admin.jar.hp_flash || ''));
  r = await admin.req('/admin/shop-settings/upi', { method: 'POST', form: { payeeName: 'Helppora Test', upiId: 'helppora@examplebank' } }); ok(r.status === 303, 'admin saves payee name and UPI ID');
}
r = await anon.req('/api/payments/qr'); ok(r.status === 401, 'QR image needs a signed-in customer', r.status);
r = await A.req('/api/payments/qr'); ok(r.status === 200 && r.headers.get('content-type') === 'image/png' && r.headers.get('x-content-type-options') === 'nosniff', 'customer receives QR image (png, nosniff)', r.status);

// service CRUD
r = await admin.req('/admin/services', { method: 'POST', form: { name: `Test Service ${tag}`, manager: 'inside', amount: '350', short: 'short', description: 'desc', details: 'one\ntwo', imageUrl: 'https://example.com/a.jpg', active: '1' } });
ok(r.status === 303, 'admin adds a service', decodeURIComponent(admin.jar.hp_flash || ''));
let cat = (await anon.req('/api/services')).data;
const svc = cat.services.find((s) => s.name === `Test Service ${tag}`);
ok(svc && svc.amount === 350 && svc.imageUrl === 'https://example.com/a.jpg', 'new service appears in public catalogue with price and image');
r = await admin.req(`/admin/services/${svc.id}`, { method: 'POST', form: { name: svc.name, manager: 'inside', amount: '400', short: 's', description: 'd', details: 'x', imageUrl: '', active: '1' } });
cat = (await anon.req('/api/services')).data; ok(cat.services.find((s) => s.id === svc.id).amount === 400, 'admin edits service price');
r = await admin.req('/admin/services', { method: 'POST', form: { name: 'Bad', manager: 'inside', amount: 'abc' } }); ok(/whole number/.test(decodeURIComponent(admin.jar.hp_flash || '')), 'invalid service price rejected');
r = await admin.req('/admin/services', { method: 'POST', form: { name: 'Bad Img', manager: 'inside', amount: '10', imageUrl: 'javascript:alert(1)' } }); ok(/image address/.test(decodeURIComponent(admin.jar.hp_flash || '')), 'javascript: image address rejected');

// ---- cart ----
r = await anon.req('/api/cart'); ok(r.status === 401, 'cart needs login', r.status);
r = await A.req('/api/cart/items', { method: 'POST', json: { serviceId: 'housekeeping' } }); ok(r.status === 201 && r.data.count === 1 && r.data.items[0].unitPrice === 499, 'add to cart (1 click) works', r.text);
r = await A.req('/api/cart/items', { method: 'POST', json: { serviceId: 'housekeeping' } }); ok(r.data.items[0].quantity === 2, 'adding again increases quantity');
r = await A.req('/api/cart/items', { method: 'POST', json: { serviceId: svc.id } }); ok(r.data.items.length === 2, 'second service added');
r = await A.req('/api/cart/items/housekeeping', { method: 'PUT', json: { quantity: 3 } }); ok(r.data.items.find((i) => i.serviceId === 'housekeeping').quantity === 3, 'set quantity to 3');
r = await A.req('/api/cart/items/housekeeping', { method: 'PUT', json: { quantity: 99 } }); ok(r.status === 422, 'quantity above max rejected', r.status);
r = await A.req('/api/cart/items/housekeeping', { method: 'PUT', json: { quantity: 'x' } }); ok(r.status === 422, 'non-numeric quantity rejected');
r = await A.req('/api/cart/items', { method: 'POST', json: { serviceId: 'nope-nope' } }); ok(r.status === 404, 'unknown service rejected', r.status);
r = await A.req('/api/cart/items', { method: 'POST', json: { serviceId: "x'; drop table orders;--" } }); ok(r.status === 422, 'malicious service id rejected');
r = await B.req('/api/cart'); ok(r.data.count === 0, "customer B cannot see customer A's cart");
r = await A.req('/api/cart'); ok(r.data.subtotal === 499 * 3 + 400 && r.data.convenienceFee === 29 && r.data.total === 499 * 3 + 400 + 29, 'cart totals computed on server', JSON.stringify(r.data));
r = await A.req(`/api/cart/items/${svc.id}`, { method: 'DELETE' }); ok(r.data.items.length === 1, 'remove service from cart');
r = await B.req('/api/cart/merge', { method: 'POST', json: { items: [{ serviceId: 'food', quantity: 2 }, { serviceId: 'bogus', quantity: 1 }, { serviceId: 'travel', quantity: 500 }] } }); ok(r.data.items.length === 2 && r.data.items.find((i) => i.serviceId === 'travel').quantity === 20, 'guest cart merge on login (ignores bad ids, caps qty)', r.text);
r = await B.req('/api/cart/items/food', { method: 'DELETE' }); r = await B.req('/api/cart/items/travel', { method: 'DELETE' });

// ---- checkout ----
r = await B.req('/api/orders', { method: 'POST', json: {} }); ok(r.status === 409 && r.data.code === 'empty_cart', 'checkout with empty cart refused', r.status);
r = await A.req('/api/orders', { method: 'POST', json: { mobile: '123' } }); ok(r.status === 422 && r.data.errors.mobile, 'checkout validates mobile', r.text);
r = await A.req('/api/orders', { method: 'POST', json: { total: 1, amount: 1, notes: 'please come after 5pm' } }); ok(r.status === 201 && r.data.total === 499 * 3 + 29, 'order created with SERVER-side total (ignores client total)', r.text);
const order = r.data;
r = await A.req('/api/cart'); ok(r.data.count === 0, 'cart emptied after checkout');
r = await A.req(`/api/orders/${order.orderId}`); ok(r.status === 200 && r.data.status === 'Pending Payment' && r.data.paymentStatus === 'Unpaid' && r.data.items[0].quantity === 3, 'order stored: Pending Payment / Unpaid', r.text);
r = await B.req(`/api/orders/${order.orderId}`); ok(r.status === 404, "customer B cannot read customer A's order", r.status);
r = await B.req('/api/orders'); ok(r.data.orders.length === 0, "customer B's order list is empty");
r = await A.req('/api/orders'); ok(r.data.orders.length === 1, 'customer A lists own orders');

// ---- UPI claim (never marks paid) ----
r = await B.req(`/api/payments/${order.paymentId}/claim`, { method: 'POST', json: { utr: '123456789012' } }); ok(r.status === 404, "customer B cannot claim customer A's payment", r.status);
r = await A.req(`/api/payments/${order.paymentId}/claim`, { method: 'POST', json: { utr: 'abc' } }); ok(r.status === 422, 'short UTR rejected');
r = await A.req(`/api/payments/${order.paymentId}/claim`, { method: 'POST', json: { utr: UTR1 } }); ok(r.status === 200 && r.data.status === 'Pending Verification', 'customer says "I have paid": becomes Pending Verification', r.text);
r = await A.req(`/api/orders/${order.orderId}`); ok(r.data.paymentStatus === 'Unpaid' && r.data.status === 'Pending Payment', 'order is STILL unpaid after the customer click', r.text);
r = await A.req(`/api/payments/${order.paymentId}/claim`, { method: 'POST', json: { utr: '999999999999' } }); ok(r.status === 409, 'cannot claim twice');
r = await A.req(`/api/payments/${order.paymentId}/claim`, { method: 'POST', json: { status: 'Verified', utr: '999999999999' } }); ok(r.status === 409, 'cannot self-verify');

// duplicate UTR on another payment
await B.req('/api/cart/items', { method: 'POST', json: { serviceId: 'food' } });
const order2 = (await B.req('/api/orders', { method: 'POST', json: {} })).data;
r = await B.req(`/api/payments/${order2.paymentId}/claim`, { method: 'POST', json: { utr: UTR1 } }); ok(r.status === 409 && r.data.errors?.utr, 'same UTR cannot be reused on another payment', r.text);

// ---- admin verification ----
r = await admin.req('/admin/payments?status=Pending%20Verification'); ok(r.status === 200 && r.text.includes(UTR1), 'admin sees the payment waiting with its UTR');
r = await admin.req(`/admin/payments/${order.paymentId}/verify`, { method: 'POST', form: { note: 'seen in bank' } }); ok(r.status === 303, 'admin verifies payment', r.status);
r = await A.req(`/api/orders/${order.orderId}`); ok(r.data.paymentStatus === 'Paid' && r.data.status === 'Confirmed', 'order becomes Paid + Confirmed only after admin verification', r.text);
r = await admin.req(`/admin/payments/${order.paymentId}/verify`, { method: 'POST', form: {} }); ok(/already verified/.test(decodeURIComponent(admin.jar.hp_flash || '')), 'verifying twice is refused');
r = await admin.req(`/admin/orders/${order.orderId}/status`, { method: 'POST', form: { status: 'In Progress' } }); ok(r.status === 303 && !/Verify the payment/.test(decodeURIComponent(admin.jar.hp_flash || '')), 'admin moves paid order to In Progress');
r = await admin.req(`/admin/orders/${order2.orderId}/status`, { method: 'POST', form: { status: 'Completed' } }); ok(/Verify the payment/.test(decodeURIComponent(admin.jar.hp_flash || '')), 'cannot complete an unpaid order');
r = await admin.req(`/admin/orders/${order.orderId}`); ok(r.status === 200 && r.text.includes('Test Cust a'), 'admin order page loads');
r = await admin.req(`/admin/payments/${order2.paymentId}/reject`, { method: 'POST', form: { note: 'No such payment found' } }); ok(r.status === 303, 'admin rejects a payment');
r = await B.req(`/api/orders/${order2.orderId}`); ok(r.data.paymentNote === 'No such payment found' && r.data.paymentState === 'Rejected', 'customer sees the rejection reason', r.text);
r = await B.req(`/api/payments/${order2.paymentId}/claim`, { method: 'POST', json: { utr: utr(5) } }); ok(r.status === 200, 'after rejection the customer can submit a corrected reference');

// ---- subscriptions ----
r = await B.req('/api/subscriptions', { method: 'POST', json: { plan: 'yearly' } }); ok(r.status === 422, 'unknown plan rejected');
r = await anon.req('/api/subscriptions', { method: 'POST', json: { plan: 'weekly' } }); ok(r.status === 401, 'subscribing needs login');
r = await A.req('/api/subscriptions', { method: 'POST', json: { plan: 'weekly', price: 1 } }); ok(r.status === 201 && r.data.subscription.price === 199 && r.data.subscription.status === 'Pending', 'weekly subscription starts Pending at the admin price (client price ignored)', r.text);
const wk = r.data;
r = await A.req('/api/subscriptions', { method: 'POST', json: { plan: 'weekly' } }); ok(r.data.paymentId === wk.paymentId && r.data.subscription.id === wk.subscription.id, 're-selecting weekly reuses the pending subscription');
r = await A.req('/api/subscriptions'); ok(r.data.active === null, 'no active subscription before payment is verified');
r = await A.req(`/api/payments/${wk.paymentId}/claim`, { method: 'POST', json: { utr: utr(7) } }); ok(r.status === 200, 'customer claims subscription payment');
r = await A.req('/api/subscriptions'); ok(r.data.active === null, 'subscription still not active after claim');
r = await admin.req(`/admin/payments/${wk.paymentId}/verify`, { method: 'POST', form: {} }); ok(r.status === 303, 'admin verifies subscription payment');
r = await A.req('/api/subscriptions'); const act = r.data.active;
const days = act ? Math.round((new Date(act.expiryDate) - new Date(act.startDate)) / 864e5) : 0;
ok(act && act.status === 'Active' && act.label === 'Weekly' && days === 7 && act.paymentStatus === 'Paid', 'weekly subscription Active for 7 days with start+expiry stored', JSON.stringify(act));
r = await B.req('/api/subscriptions'); ok(r.data.active === null && r.data.subscriptions.length === 0, "customer B cannot see A's subscription");
r = await B.req('/api/subscriptions', { method: 'POST', json: { plan: 'monthly' } }); const mo = r.data; ok(r.status === 201 && mo.subscription.price === 699, 'monthly subscription starts Pending at 699');
await B.req(`/api/payments/${mo.paymentId}/claim`, { method: 'POST', json: { utr: utr(8) } });
await admin.req(`/admin/payments/${mo.paymentId}/verify`, { method: 'POST', form: {} });
r = await B.req('/api/subscriptions'); const mdays = r.data.active ? Math.round((new Date(r.data.active.expiryDate) - new Date(r.data.active.startDate)) / 864e5) : 0; ok(r.data.active?.label === 'Monthly' && mdays === 30, 'monthly subscription Active for 30 days');
r = await admin.req('/admin/subscriptions'); ok(r.status === 200 && r.text.includes('Weekly') && r.text.includes('Monthly'), 'admin sees weekly and monthly subscriptions');
r = await admin.req('/admin/subscriptions?status=Active'); ok(r.status === 200, 'admin filters active subscriptions');
r = await admin.req('/admin/customers'); ok(r.text.includes('Weekly · until'), 'admin customers list shows subscription');

// plan with price 0 cannot be bought
await admin.req('/admin/shop-settings/plans/weekly', { method: 'POST', form: { price: '0', active: '1' } });
r = await B.req('/api/subscriptions', { method: 'POST', json: { plan: 'weekly' } }); ok(r.status === 409, 'unpriced plan cannot be bought', r.status);
await admin.req('/admin/shop-settings/plans/weekly', { method: 'POST', form: { price: '199', active: '1' } });

// ---- expiry computed from date ----
const { default: pg } = await import('pg');
if (process.env.DATABASE_URL) {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: false }); await db.connect();
  await db.query("update subscriptions set expiry_date = now() - interval '1 day', start_date = now() - interval '8 days' where id = $1", [act.id]);
  await db.end();
  r = await A.req('/api/subscriptions'); ok(r.data.active === null && r.data.subscriptions[0].status === 'Expired', 'past-expiry subscription reported as Expired', JSON.stringify(r.data.subscriptions[0]));
  r = await admin.req('/admin/subscriptions?status=Expired'); ok(r.text.includes('Test Cust a'), 'admin Expired filter lists it');
}

// ---- admin logout ----
r = await admin.req('/admin/logout', { method: 'POST', form: {} }); ok(r.status === 303, 'admin logout');
r = await admin.req('/admin/orders'); ok(r.status === 302, 'after logout admin pages are blocked again', r.status);

// ---- cross-site request protection ----
const evil = await new Client().req('/api/cart/items', { method: 'POST', json: { serviceId: 'food' }, headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } }); ok(evil.status === 403, 'cross-site POST blocked', evil.status);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
