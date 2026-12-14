// Database queries for the shop: services, subscription plans, cart, orders, subscriptions and UPI payments.
// Values always go in as parameters ($1, $2, ...). Money is whole rupees (INR). Every customer-facing query
// takes the customer's id, so one customer can never read or change another customer's cart, orders or subscriptions.
import crypto from 'node:crypto';

const camel = (r) => r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
const iso = (d) => (d instanceof Date ? d.toISOString() : d ?? null);
const makeId = (prefix, len = 6) => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (const byte of crypto.randomBytes(len)) out += chars[byte % chars.length];
  return `${prefix}-${out}`;
};

export const ORDER_STATUSES = ['Pending Payment', 'Confirmed', 'In Progress', 'Completed', 'Cancelled'];
export const MAX_QTY = 20;

// An Active subscription whose expiry date has passed is reported as Expired (no background job needed).
const SUB_STATUS = "case when s.status = 'Active' and s.expiry_date <= now() then 'Expired' else s.status end";

const serviceRow = (r) => r && ({ ...camel(r), details: Array.isArray(r.details) ? r.details : [] });
const subRow = (r) => r && ({ ...camel(r), startDate: iso(r.start_date), expiryDate: iso(r.expiry_date), createdAt: iso(r.created_at) });

export function createShopRepo(pool) {
  const q = (text, params) => pool.query(text, params);
  const many = async (text, params, c = pool) => (await c.query(text, params)).rows.map(camel);
  const one = async (text, params, c = pool) => camel((await c.query(text, params)).rows[0]) || null;
  async function tx(fn) {
    const c = await pool.connect();
    try {
      await c.query('begin');
      const out = await fn(c);
      await c.query('commit');
      return out;
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally { c.release(); }
  }

  const loadOrderItems = async (orderIds, c = pool) => {
    if (!orderIds.length) return {};
    const rows = await many('select order_id, service_id, service_name, unit_price, quantity from order_items where order_id = any($1) order by service_name', [orderIds], c);
    const by = {};
    for (const r of rows) (by[r.orderId] ||= []).push({ serviceId: r.serviceId, name: r.serviceName, unitPrice: r.unitPrice, quantity: r.quantity });
    return by;
  };
  const withItems = async (orders, c = pool) => {
    const by = await loadOrderItems(orders.map((o) => o.orderId), c);
    return orders.map((o) => ({ ...o, createdAt: iso(o.createdAt), items: by[o.orderId] || [] }));
  };

  return {
    shopTx: tx,

    // ---------- one-time flags ----------
    getMeta: async (key) => (await one('select value from app_meta where key = $1', [key]))?.value ?? null,
    // Copies the built-in services into the table exactly once (never again, so an admin's deletes stay deleted).
    async seedServicesOnce(list) {
      return tx(async (c) => {
        await c.query("select pg_advisory_xact_lock(7001)");
        if ((await c.query("select 1 from app_meta where key = 'services_seeded'")).rowCount) return 0;
        let i = 0;
        for (const s of list) {
          await c.query('insert into services (id, manager, name, short, description, details, amount, sort_order) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (id) do nothing',
            [s.id, s.manager, s.name, s.short || '', s.description || '', JSON.stringify(s.details || []), s.amount, (i += 10)]);
        }
        await c.query("insert into app_meta (key, value) values ('services_seeded', now()::text)");
        return list.length;
      });
    },

    // One time (12 Dec 2026): bring back any built-in service that is missing. Services that still exist are left alone.
    async restoreBuiltInServicesOnce(list) {
      return tx(async (c) => {
        await c.query("select pg_advisory_xact_lock(7003)");
        if ((await c.query("select 1 from app_meta where key = 'services_restored_1'")).rowCount) return 0;
        let n = 0, i = 0;
        for (const s of list) {
          n += (await c.query('insert into services (id, manager, name, short, description, details, amount, sort_order) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (id) do nothing',
            [s.id, s.manager, s.name, s.short || '', s.description || '', JSON.stringify(s.details || []), s.amount, (i += 10)])).rowCount;
        }
        await c.query("insert into app_meta (key, value) values ('services_restored_1', now()::text)");
        return n;
      });
    },

    // One time: give the built-in services their pictures (client/public/services/<id>.svg). Later changes in the admin are never overwritten.
    async seedServiceImagesOnce(ids) {
      return tx(async (c) => {
        await c.query("select pg_advisory_xact_lock(7002)");
        if ((await c.query("select 1 from app_meta where key = 'service_images_seeded'")).rowCount) return 0;
        let n = 0;
        for (const id of ids) n += (await c.query("update services set image_url = $2 where id = $1 and coalesce(image_url, '') = ''", [id, `/services/${id}.svg`])).rowCount;
        await c.query("insert into app_meta (key, value) values ('service_images_seeded', now()::text)");
        return n;
      });
    },

    // ---------- services ----------
    listServices: async ({ all = false } = {}) => (await many(`select * from services ${all ? '' : 'where active'} order by sort_order, name`)).map(serviceRow),
    getService: async (id) => serviceRow(await one('select * from services where id = $1', [String(id)])),
    createService: async (s) => serviceRow(await one(`insert into services (id, manager, name, short, description, details, amount, image_url, active, sort_order)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9, coalesce((select max(sort_order) from services), 0) + 10) returning *`,
      [s.id, s.manager, s.name, s.short, s.description, JSON.stringify(s.details), s.amount, s.imageUrl, s.active])),
    updateService: async (id, s) => serviceRow(await one(`update services set manager=$2, name=$3, short=$4, description=$5, details=$6, amount=$7, image_url=$8, active=$9, updated_at=now()
      where id = $1 returning *`, [id, s.manager, s.name, s.short, s.description, JSON.stringify(s.details), s.amount, s.imageUrl, s.active])),
    deleteService: async (id) => (await q('delete from services where id = $1', [id])).rowCount,

    // ---------- subscription plans ----------
    listPlans: async () => many('select plan, label, duration_days, price, active from subscription_plans order by duration_days'),
    updatePlan: async (plan, { price, active }) => (await q('update subscription_plans set price = $2, active = $3, updated_at = now() where plan = $1', [plan, price, active])).rowCount,

    // ---------- cart (one per signed-in customer) ----------
    getCart: (customerId) => many(`select c.service_id, c.quantity, s.name, s.amount, s.image_url, s.manager
      from cart_items c join services s on s.id = c.service_id where c.customer_id = $1 and s.active order by c.added_at`, [customerId]),
    // Adds `delta` (default 1) of a service, never above MAX_QTY. Returns false when the service does not exist or is switched off.
    async addToCart(customerId, serviceId, delta = 1) {
      const r = await q(`insert into cart_items (customer_id, service_id, quantity) select $1, id, least($3::int, ${MAX_QTY}) from services where id = $2 and active
        on conflict (customer_id, service_id) do update set quantity = least(cart_items.quantity + $3::int, ${MAX_QTY})`, [customerId, String(serviceId), delta]);
      return r.rowCount === 1;
    },
    // Sets an exact quantity; 0 removes the line.
    async setCartQuantity(customerId, serviceId, quantity) {
      if (quantity <= 0) { await q('delete from cart_items where customer_id = $1 and service_id = $2', [customerId, String(serviceId)]); return true; }
      return (await q('update cart_items set quantity = $3 where customer_id = $1 and service_id = $2', [customerId, String(serviceId), Math.min(quantity, MAX_QTY)])).rowCount === 1;
    },
    removeFromCart: async (customerId, serviceId) => (await q('delete from cart_items where customer_id = $1 and service_id = $2', [customerId, String(serviceId)])).rowCount,
    clearCart: (customerId) => q('delete from cart_items where customer_id = $1', [customerId]),

    // ---------- checkout: cart -> order + payment, in one transaction ----------
    // Prices come from the services table at this moment; nothing the browser sends can change them.
    async createOrderFromCart(customerId, contact, fee) {
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          return await tx(async (c) => {
            const lines = await many(`select c.service_id, c.quantity, s.name, s.amount from cart_items c join services s on s.id = c.service_id
              where c.customer_id = $1 and s.active for update of c`, [customerId], c);
            if (!lines.length) return null;
            const subtotal = lines.reduce((n, l) => n + l.amount * l.quantity, 0);
            const total = subtotal + fee;
            const orderId = makeId('ORD');
            await c.query(`insert into orders (order_id, customer_id, subtotal, convenience_fee, total, contact_name, mobile, location, notes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
              [orderId, customerId, subtotal, fee, total, contact.name, contact.mobile, contact.location, contact.notes]);
            for (const l of lines) await c.query('insert into order_items (order_id, service_id, service_name, unit_price, quantity) values ($1,$2,$3,$4,$5)', [orderId, l.serviceId, l.name, l.amount, l.quantity]);
            const payment = await one("insert into payments (kind, order_id, customer_id, amount) values ('order', $1, $2, $3) returning id, status, amount", [orderId, customerId, total], c);
            await c.query('delete from cart_items where customer_id = $1', [customerId]);
            return { orderId, total, subtotal, fee, paymentId: payment.id };
          });
        } catch (e) { if (e.code !== '23505') throw e; /* order id clash: try another */ }
      }
      throw new Error('Could not create an order id');
    },

    // ---------- orders ----------
    async listOrdersForCustomer(customerId) {
      const orders = await many(`select o.*, (select p.id from payments p where p.order_id = o.order_id order by p.created_at desc limit 1) as payment_id,
        (select p.status from payments p where p.order_id = o.order_id order by p.created_at desc limit 1) as payment_state
        from orders o where o.customer_id = $1 order by o.created_at desc limit 200`, [customerId]);
      return withItems(orders);
    },
    async getOrderForCustomer(customerId, orderId) {
      const o = await one(`select o.*, (select p.id from payments p where p.order_id = o.order_id order by p.created_at desc limit 1) as payment_id,
        (select p.status from payments p where p.order_id = o.order_id order by p.created_at desc limit 1) as payment_state,
        (select p.admin_note from payments p where p.order_id = o.order_id order by p.created_at desc limit 1) as payment_note
        from orders o where o.order_id = $1 and o.customer_id = $2`, [String(orderId), customerId]);
      return o ? (await withItems([o]))[0] : null;
    },
    async adminListOrders({ status = '' } = {}) {
      const orders = await many(`select o.*, c.name as customer_name, c.email as customer_email,
        (select p.status from payments p where p.order_id = o.order_id order by p.created_at desc limit 1) as payment_state
        from orders o join customers c on c.id = o.customer_id where ($1 = '' or o.status = $1) order by o.created_at desc limit 2000`, [status]);
      return withItems(orders);
    },
    async adminGetOrder(orderId) {
      const o = await one(`select o.*, c.name as customer_name, c.email as customer_email from orders o join customers c on c.id = o.customer_id where o.order_id = $1`, [String(orderId)]);
      if (!o) return null;
      const [order] = await withItems([o]);
      order.payments = await many('select id, status, amount, utr, claimed_at, verified_by, verified_at, admin_note, created_at from payments where order_id = $1 order by created_at desc', [order.orderId]);
      return order;
    },
    // Admin moves an order along. Paid orders can't go back to "Pending Payment", and an unpaid order can't be started.
    async setOrderStatus(orderId, status) {
      if (!ORDER_STATUSES.includes(status)) return { error: 'Unknown status.' };
      const o = await one('select status, payment_status from orders where order_id = $1', [String(orderId)]);
      if (!o) return { error: 'Order not found.' };
      if (status === 'Pending Payment' && o.paymentStatus === 'Paid') return { error: 'A paid order cannot go back to Pending Payment.' };
      if ((status === 'In Progress' || status === 'Completed') && o.paymentStatus !== 'Paid') return { error: 'Verify the payment before starting or completing this order.' };
      await q('update orders set status = $2, updated_at = now() where order_id = $1', [String(orderId), status]);
      return { ok: true, prev: o.status };
    },

    // ---------- subscriptions ----------
    // Starts a purchase: reuses an unpaid pending subscription of the same plan, otherwise makes a new one. Price is read from the plan row.
    async createSubscription(customerId, plan) {
      return tx(async (c) => {
        const p = await one('select * from subscription_plans where plan = $1 and active and price > 0', [plan], c);
        if (!p) return { error: 'This plan is not available right now.' };
        let sub = await one("select * from subscriptions where customer_id = $1 and plan = $2 and status = 'Pending' order by created_at desc limit 1 for update", [customerId, plan], c);
        if (sub && sub.price !== p.price) { // price changed since: start a fresh one at the current price
          await c.query("update subscriptions set status = 'Cancelled' where id = $1", [sub.id]);
          sub = null;
        }
        if (!sub) sub = await one('insert into subscriptions (customer_id, plan, label, price, duration_days) values ($1,$2,$3,$4,$5) returning *', [customerId, p.plan, p.label, p.price, p.durationDays], c);
        let pay = await one("select id, status from payments where subscription_id = $1 order by created_at desc limit 1", [sub.id], c);
        if (!pay || pay.status === 'Verified') pay = await one("insert into payments (kind, subscription_id, customer_id, amount) values ('subscription', $1, $2, $3) returning id, status", [sub.id, customerId, sub.price], c);
        return { subscription: subRow(sub), paymentId: pay.id };
      });
    },
    async mySubscriptions(customerId) {
      const rows = await many(`select s.*, ${SUB_STATUS} as effective_status,
        (select p.id from payments p where p.subscription_id = s.id order by p.created_at desc limit 1) as payment_id,
        (select p.status from payments p where p.subscription_id = s.id order by p.created_at desc limit 1) as payment_state
        from subscriptions s where s.customer_id = $1 and s.status <> 'Cancelled' order by s.created_at desc limit 50`, [customerId]);
      return rows.map((r) => ({ ...r, startDate: iso(r.startDate), expiryDate: iso(r.expiryDate), createdAt: iso(r.createdAt), status: r.effectiveStatus }));
    },
    async adminListSubscriptions({ status = '' } = {}) {
      const rows = await many(`select * from (select s.*, ${SUB_STATUS} as effective_status, c.name as customer_name, c.email as customer_email, c.mobile as customer_mobile,
        (select p.status from payments p where p.subscription_id = s.id order by p.created_at desc limit 1) as payment_state
        from subscriptions s join customers c on c.id = s.customer_id) x where ($1 = '' or x.effective_status = $1) order by x.created_at desc limit 2000`, [status]);
      return rows.map((r) => ({ ...r, startDate: iso(r.startDate), expiryDate: iso(r.expiryDate), createdAt: iso(r.createdAt), status: r.effectiveStatus }));
    },
    subscriptionCounts: async () => Object.fromEntries((await many(`select ${SUB_STATUS} as st, count(*)::int n from subscriptions s group by 1`)).map((r) => [r.st, r.n])),
    async cancelSubscription(id) {
      return (await q("update subscriptions set status = 'Cancelled' where id = $1 and status in ('Pending', 'Active')", [id])).rowCount;
    },

    // ---------- payments ----------
    // The customer says "I have paid" and gives the UPI reference. This NEVER marks anything paid: it only queues the payment for an admin.
    async claimPayment(customerId, paymentId, utr) {
      try {
        return await one(`update payments set status = 'Pending Verification', utr = $3, claimed_at = now()
          where id = $1 and customer_id = $2 and status in ('Awaiting Payment', 'Rejected') returning id, status, kind, order_id, subscription_id, amount`, [paymentId, customerId, utr]);
      } catch (e) { if (e.code === '23505') return { duplicateUtr: true }; throw e; }
    },
    getPaymentForCustomer: (customerId, paymentId) => one('select id, kind, order_id, subscription_id, amount, status, utr, admin_note from payments where id = $1 and customer_id = $2', [paymentId, customerId]),
    async adminListPayments({ status = '' } = {}) {
      return many(`select p.*, c.name as customer_name, c.email as customer_email, c.mobile as customer_mobile, s.label as plan_label
        from payments p join customers c on c.id = p.customer_id left join subscriptions s on s.id = p.subscription_id
        where ($1 = '' or p.status = $1) order by (p.status = 'Pending Verification') desc, p.created_at desc limit 2000`, [status]);
    },
    adminGetPayment: (id) => one(`select p.*, c.name as customer_name, c.email as customer_email, c.mobile as customer_mobile, s.label as plan_label, s.duration_days
      from payments p join customers c on c.id = p.customer_id left join subscriptions s on s.id = p.subscription_id where p.id = $1`, [id]),
    paymentCounts: async () => Object.fromEntries((await many('select status, count(*)::int n from payments group by 1')).map((r) => [r.status, r.n])),
    // Admin confirms the money arrived. For an order: marks it paid and Confirmed. For a subscription: activates it from now (or from the end of a
    // current active one) for its duration. Safe to press twice: a Verified payment is never changed again.
    async verifyPayment(id, adminEmail, note = '') {
      return tx(async (c) => {
        const p = await one('select * from payments where id = $1 for update', [id], c);
        if (!p) return { error: 'Payment not found.' };
        if (p.status === 'Verified') return { error: 'This payment is already verified.' };
        await c.query("update payments set status = 'Verified', verified_by = $2, verified_at = now(), admin_note = $3 where id = $1", [id, adminEmail, note]);
        if (p.kind === 'order') {
          await c.query("update orders set payment_status = 'Paid', status = case when status = 'Pending Payment' then 'Confirmed' else status end, updated_at = now() where order_id = $1", [p.orderId]);
          return { ok: true, kind: 'order', orderId: p.orderId };
        }
        const sub = await one('select * from subscriptions where id = $1 for update', [p.subscriptionId], c);
        const startAt = (await one(`select greatest(now(), coalesce((select max(expiry_date) from subscriptions where customer_id = $1 and status = 'Active' and id <> $2), now())) as t`, [p.customerId, sub.id], c)).t;
        await c.query(`update subscriptions set status = 'Active', payment_status = 'Paid', start_date = $2, expiry_date = $2::timestamptz + make_interval(days => duration_days) where id = $1`, [sub.id, startAt]);
        return { ok: true, kind: 'subscription', subscriptionId: sub.id };
      });
    },
    async rejectPayment(id, adminEmail, note = '') {
      const r = await q("update payments set status = 'Rejected', verified_by = $2, verified_at = now(), admin_note = $3 where id = $1 and status in ('Awaiting Payment', 'Pending Verification')", [id, adminEmail, note]);
      return r.rowCount === 1;
    },

    // ---------- UPI payment settings ----------
    getPaymentSettings: async () => (await one('select payee_name, upi_id, qr_mime, (qr_data is not null) as has_qr, updated_at from payment_settings where id = 1')) || { payeeName: '', upiId: '', hasQr: false },
    getQr: async () => { const r = (await q('select qr_mime, qr_data from payment_settings where id = 1')).rows[0]; return r?.qr_data ? { mime: r.qr_mime, data: r.qr_data } : null; },
    savePaymentInfo: (payeeName, upiId, by) => q('update payment_settings set payee_name = $1, upi_id = $2, updated_at = now(), updated_by = $3 where id = 1', [payeeName, upiId, by]),
    ensureServiceImagesTable: () => q(`create table if not exists public.service_images (
        service_id text primary key,
        mime       text not null,
        data       bytea not null,
        updated_at timestamptz not null default now()
      );
      alter table public.service_images enable row level security;`),
    getServiceImage: async (id) => { const r = (await q('select mime, data, updated_at from service_images where service_id = $1', [String(id)])).rows[0]; return r || null; },
    saveServiceImage: async (id, mime, data) => {
      await q('insert into service_images (service_id, mime, data) values ($1, $2, $3) on conflict (service_id) do update set mime = $2, data = $3, updated_at = now()', [String(id), mime, data]);
      return serviceRow(await one('update services set image_url = $2, updated_at = now() where id = $1 returning *', [String(id), `/api/service-image/${id}`]));
    },
    saveQr: (mime, data, by) => q('update payment_settings set qr_mime = $1, qr_data = $2, updated_at = now(), updated_by = $3 where id = 1', [mime, data, by]),

    // ---------- admin: customers with their current subscription ----------
    async listCustomersWithSubscription(term = '') {
      const like = `%${String(term).replace(/[\\%_]/g, '\\$&')}%`;
      return many(`select c.id, c.email, c.name, c.mobile, c.location, c.created_at, c.last_login_at, c.disabled,
        (select s.label || ' · until ' || to_char(s.expiry_date at time zone 'Asia/Kolkata', 'DD Mon YYYY') from subscriptions s where s.customer_id = c.id and s.status = 'Active' and s.expiry_date > now() order by s.expiry_date desc limit 1) as active_plan,
        (select count(*)::int from orders o where o.customer_id = c.id) as order_count
        from customers c where ($1 = '' or c.name ilike $2 escape '\\' or c.email ilike $2 escape '\\' or c.mobile ilike $2 escape '\\' or c.location ilike $2 escape '\\')
        order by c.created_at desc limit 2000`, [term, like]);
    },
    shopStats: async () => one(`select
      (select count(*)::int from orders) orders,
      (select count(*)::int from orders where status = 'Pending Payment') orders_pending,
      (select coalesce(sum(total), 0)::int from orders where payment_status = 'Paid') revenue,
      (select count(*)::int from payments where status = 'Pending Verification') payments_to_verify,
      (select count(*)::int from subscriptions where status = 'Active' and expiry_date > now()) subs_active`),
  };
}
