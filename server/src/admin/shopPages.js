// Admin pages for the shop: orders, UPI payment verification, subscriptions, services, plan prices and payment settings.
// Everything that comes from customers or the database goes through esc().
import { esc, frame, when, inr, contactLinks, phoneDigits } from '../adminView.js';
import { ORDER_STATUSES } from '../shopRepo.js';

const CONFIRM = `<script>document.addEventListener('submit',function(e){var m=e.target.getAttribute('data-confirm');if(m&&!confirm(m))e.preventDefault()})</script>`;
const page = (o, title, active, content) => frame({ title, active, user: o.user, content, storeName: 'Supabase', nav: o.nav, flash: o.flash, note: o.note });
const opts = (list, cur) => list.map((v) => `<option${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
const chips = (base, items, cur) => `<div class="tools">${items.map(([v, l]) => `<a class="chip${cur === v ? ' on' : ''}" href="${base}${v ? `?status=${encodeURIComponent(v)}` : ''}" style="text-decoration:none">${esc(l)}</a>`).join('')}</div>`;
const payClass = (s) => (s === 'Verified' || s === 'Paid' || s === 'Active' || s === 'Completed' || s === 'Confirmed' ? 'ok' : s === 'Rejected' || s === 'Expired' || s === 'Cancelled' ? 'bad' : 'wait');
const tag = (s) => `<span class="st ${payClass(s)}">${esc(s || '-')}</span>`;
const dl = (rows) => `<dl class="kv">${rows.filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '');
const MODULE_CSS = '<style>.thumb{width:44px;height:44px;border-radius:10px;object-fit:cover;background:var(--head);display:block}.qr{max-width:260px;width:100%;border:1px solid var(--line);border-radius:14px;background:#fff;padding:8px}.f textarea{min-height:90px}.f.row{display:flex;align-items:center;gap:8px}.f.row input{width:auto}</style>';

// ---------- dashboard cards ----------
export function shopDashboardExtras({ shop, subs, pays }) {
  const card = (cls, n, label, small, href) => `<a href="${href}" class="stat ${cls}" style="text-decoration:none;color:inherit"><div class="n">${n}</div><div class="l">${label}</div>${small ? `<small>${small}</small>` : ''}</a>`;
  return `<h2>Shop</h2><div class="cards">
${card(shop.paymentsToVerify ? 'r' : '', shop.paymentsToVerify, 'UPI payments to verify', 'Customers say they have paid', '/admin/payments?status=Pending%20Verification')}
${card('o', shop.orders, 'Orders', `${shop.ordersPending} awaiting payment`, '/admin/orders')}
${card('g', esc(inr(shop.revenue) || '₹0'), 'Verified revenue', 'Orders with a verified payment', '/admin/orders')}
${card('g', subs.Active || 0, 'Active subscriptions', `${subs.Pending || 0} pending · ${subs.Expired || 0} expired`, '/admin/subscriptions')}
</div>`;
}

// ---------- orders ----------
export function ordersPage(o, orders, status) {
  const rows = orders.map((x) => `<tr><td><a href="/admin/orders/${encodeURIComponent(x.orderId)}"><strong>${esc(x.orderId)}</strong></a><br><small>${esc(when(x.createdAt))}</small></td>
<td>${esc(x.customerName)}<br><small>${esc(x.customerEmail)}</small></td><td>${x.items.map((i) => `${esc(i.name)} × ${i.quantity}`).join('<br>')}</td>
<td>${esc(inr(x.total))}</td><td>${tag(x.paymentState || 'Awaiting Payment')}</td><td>${tag(x.status)}</td></tr>`).join('');
  const content = `<h1>Orders</h1><p class="sub">Every cart that a customer checked out. Verify the payment first, then move the order along.</p>
${chips('/admin/orders', [['', 'All'], ...ORDER_STATUSES.map((s) => [s, s])], status)}
<div class="wrap">${orders.length ? `<table style="min-width:760px"><thead><tr><th>Order</th><th>Customer</th><th>Services</th><th>Total</th><th>Payment</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">No orders here yet.</div>'}</div>`;
  return page(o, 'Orders', 'orders', content);
}
export function orderPage(o, ord) {
  const items = ord.items.map((i) => `<tr><td>${esc(i.name)}</td><td>${esc(inr(i.unitPrice))}</td><td>${i.quantity}</td><td>${esc(inr(i.unitPrice * i.quantity))}</td></tr>`).join('');
  const pays = ord.payments.map((p) => `<div class="noti"><span><a href="/admin/payments/${p.id}">${esc(inr(p.amount))} · ${tag(p.status)}</a><br><small>${p.utr ? `UTR ${esc(p.utr)}` : 'No reference yet'}</small></span><small>${esc(when(p.createdAt))}</small></div>`).join('');
  const content = `<h1>${esc(ord.orderId)}</h1><p class="sub"><a href="/admin/orders">&larr; All orders</a></p>${contactLinks({ mobile: ord.mobile, email: ord.customerEmail })}
<div class="row2"><div class="panel"><h2>Details</h2>${dl([
    ['Customer', esc(ord.contactName)], ['Account', esc(ord.customerEmail)], ['Mobile', esc(ord.mobile)], ['Address', esc(ord.location)], ['Customer notes', esc(ord.notes)],
    ['Placed', esc(when(ord.createdAt))], ['Payment', tag(ord.paymentStatus)], ['Order status', tag(ord.status)]])}
<h2 style="margin-top:20px">Services</h2><div class="wrap"><table style="min-width:420px"><thead><tr><th>Service</th><th>Price</th><th>Qty</th><th>Amount</th></tr></thead><tbody>${items}
<tr><td colspan="3" style="text-align:right">Convenience fee</td><td>${esc(inr(ord.convenienceFee))}</td></tr><tr><td colspan="3" style="text-align:right"><strong>Total</strong></td><td><strong>${esc(inr(ord.total))}</strong></td></tr></tbody></table></div></div>
<div class="panel"><h2>Update order</h2><form method="post" action="/admin/orders/${encodeURIComponent(ord.orderId)}/status"><div class="f"><label for="status">Status</label><select id="status" name="status">${opts(ORDER_STATUSES, ord.status)}</select></div><button class="btn2" type="submit">Save status</button></form>
${ord.paymentStatus !== 'Paid' ? '<p class="sub" style="margin-top:12px">This order cannot be started until its payment is verified.</p>' : ''}
<h2 style="margin-top:22px">Payments</h2>${pays || '<div class="empty">No payment recorded.</div>'}</div></div>`;
  return page(o, ord.orderId, 'orders', content);
}

// ---------- payments ----------
export function paymentsPage(o, pays, status) {
  const rows = pays.map((p) => `<tr><td><a href="/admin/payments/${p.id}"><strong>${esc(inr(p.amount))}</strong></a><br><small>${esc(when(p.createdAt))}</small></td>
<td>${esc(p.customerName)}<br><small>${esc(p.customerEmail)}</small></td><td>${p.kind === 'order' ? `Order <a href="/admin/orders/${encodeURIComponent(p.orderId)}">${esc(p.orderId)}</a>` : `${esc(p.planLabel || '')} subscription`}</td>
<td>${p.utr ? esc(p.utr) : '<small>not given yet</small>'}</td><td>${tag(p.status)}</td></tr>`).join('');
  const content = `<h1>Payments</h1><p class="sub">Customers pay by scanning your UPI QR code and then tell us the reference number. Nothing is marked paid until you check your bank or UPI app and press <strong>Verify</strong>.</p>
${chips('/admin/payments', [['', 'All'], ['Pending Verification', 'To verify'], ['Awaiting Payment', 'Not paid yet'], ['Verified', 'Verified'], ['Rejected', 'Rejected']], status)}
<div class="wrap">${pays.length ? `<table style="min-width:720px"><thead><tr><th>Amount</th><th>Customer</th><th>For</th><th>UPI reference (UTR)</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">No payments here.</div>'}</div>`;
  return page(o, 'Payments', 'pay', content);
}
export function paymentPage(o, p) {
  const open = p.status === 'Pending Verification' || p.status === 'Awaiting Payment';
  const target = p.kind === 'order' ? `Order <a href="/admin/orders/${encodeURIComponent(p.orderId)}">${esc(p.orderId)}</a>` : `${esc(p.planLabel || '')} subscription (${p.durationDays} days)`;
  const content = `<h1>Payment of ${esc(inr(p.amount))}</h1><p class="sub"><a href="/admin/payments">&larr; All payments</a></p>
<div class="row2"><div class="panel"><h2>Details</h2>${dl([
    ['Status', tag(p.status)], ['For', target], ['Customer', esc(p.customerName)], ['Email', esc(p.customerEmail)], ['Mobile', esc(p.customerMobile)],
    ['Amount to receive', `<strong>${esc(inr(p.amount))}</strong>`], ['UPI reference (UTR)', p.utr ? `<strong>${esc(p.utr)}</strong>` : 'The customer has not entered one yet'],
    ['Customer said paid', p.claimedAt ? esc(when(p.claimedAt)) : ''], ['Checked by', p.verifiedBy ? `${esc(p.verifiedBy)} · ${esc(when(p.verifiedAt))}` : ''], ['Admin note', esc(p.adminNote)]])}</div>
<div class="panel"><h2>Check and decide</h2><p class="sub">Open your bank or UPI app, find a credit of <strong>${esc(inr(p.amount))}</strong> with this reference number, then press Verify. The customer pressing "I have paid" is not proof.</p>
${open ? `<form method="post" action="/admin/payments/${p.id}/verify" data-confirm="Verify this payment? ${esc(inr(p.amount))} will be marked as received."><div class="f"><label for="note">Note (optional)</label><input id="note" name="note" maxlength="200"></div><button class="btn2" type="submit">Verify: money received</button></form>
<form method="post" action="/admin/payments/${p.id}/reject" style="margin-top:10px" data-confirm="Reject this payment? The customer can try again with a correct reference."><div class="f"><label for="rnote">Reason (shown to the customer)</label><input id="rnote" name="note" maxlength="200" placeholder="e.g. No such payment found"></div><button class="btn2 danger" type="submit">Reject</button></form>`
    : '<p>This payment is closed.</p>'}</div></div>${CONFIRM}`;
  return page(o, 'Payment', 'pay', content);
}

// ---------- subscriptions ----------
export function subscriptionsPage(o, subs, status, counts) {
  const rows = subs.map((s) => `<tr><td><strong>${esc(s.label)}</strong><br><small>${esc(inr(s.price))}</small></td><td>${esc(s.customerName)}<br><small>${esc(s.customerEmail)}</small></td>
<td>${tag(s.status)}</td><td>${tag(s.paymentStatus)}${s.paymentState && s.paymentState !== 'Verified' ? `<br><small>${esc(s.paymentState)}</small>` : ''}</td><td>${esc(day(s.startDate)) || '<small>not started</small>'}</td><td>${esc(day(s.expiryDate))}</td>
<td>${s.status === 'Active' || s.status === 'Pending' ? `<form class="inline" method="post" action="/admin/subscriptions/${s.id}/cancel" data-confirm="Cancel this subscription?"><button class="btn2 ghost" type="submit">Cancel</button></form>` : ''}</td></tr>`).join('');
  const content = `<h1>Subscriptions</h1><p class="sub">Weekly and monthly plans. A subscription becomes <strong>Active</strong> when you verify its payment, and turns <strong>Expired</strong> by itself on its expiry date.</p>
${chips('/admin/subscriptions', [['', 'All'], ['Active', `Active (${counts.Active || 0})`], ['Pending', `Pending (${counts.Pending || 0})`], ['Expired', `Expired (${counts.Expired || 0})`], ['Cancelled', 'Cancelled']], status)}
<div class="wrap">${subs.length ? `<table style="min-width:820px"><thead><tr><th>Plan</th><th>Customer</th><th>Status</th><th>Payment</th><th>Started</th><th>Expires</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">No subscriptions here.</div>'}</div>${CONFIRM}`;
  return page(o, 'Subscriptions', 'subs', content);
}

// ---------- services ----------
const serviceForm = (action, s = {}, submit = 'Save', withPicture = false) => `<form method="post" action="${action}"${withPicture ? ' enctype="multipart/form-data"' : ''}>
<div class="f"><label for="name">Service name</label><input id="name" name="name" value="${esc(s.name || '')}" required minlength="2" maxlength="80"></div>
<div class="f"><label for="manager">Section</label><select id="manager" name="manager"><option value="inside"${s.manager === 'inside' ? ' selected' : ''}>Inside House Manager</option><option value="outside"${s.manager === 'outside' ? ' selected' : ''}>Outside House Manager</option></select></div>
<div class="f"><label for="amount">Price (₹)</label><input id="amount" name="amount" type="number" min="0" max="1000000" step="1" value="${esc(s.amount ?? '')}" required></div>
<div class="f"><label for="short">Short line (shown on the card)</label><input id="short" name="short" value="${esc(s.short || '')}" maxlength="160"></div>
<div class="f"><label for="description">Description</label><textarea id="description" name="description" maxlength="600">${esc(s.description || '')}</textarea></div>
<div class="f"><label for="details">What is included (one per line)</label><textarea id="details" name="details" maxlength="900">${esc((s.details || []).join('\n'))}</textarea></div>
${withPicture ? '<div class="f"><label for="picture">Picture (PNG, JPG or WebP, up to 2 MB, optional)</label><input id="picture" name="picture" type="file" accept="image/png,image/jpeg,image/webp"></div>' : ''}<input type="hidden" name="imageUrl" value="${esc(s.imageUrl || '')}">
<div class="f row"><input id="active" name="active" type="checkbox" value="1"${s.active === false ? '' : ' checked'}><label for="active">Shown on the website</label></div>
<button class="btn2" type="submit">${esc(submit)}</button></form>`;
export function servicesPage(o, list) {
  const rows = list.map((s) => `<tr><td>${s.imageUrl ? `<img class="thumb" src="${esc(s.imageUrl)}" alt="" loading="lazy">` : '<span class="thumb"></span>'}</td><td><a href="/admin/services/${encodeURIComponent(s.id)}"><strong>${esc(s.name)}</strong></a><br><small>${s.manager === 'inside' ? 'Inside' : 'Outside'} House Manager</small></td>
<td>${esc(inr(s.amount))}</td><td>${s.active ? tag('Active') : '<span class="st wait">Hidden</span>'}</td></tr>`).join('');
  const content = `${MODULE_CSS}<h1>Services</h1><p class="sub">What customers can add to their cart. Price changes apply to new carts and orders straight away; old orders keep the price they were placed at.</p>
<div class="wrap">${list.length ? `<table style="min-width:520px"><thead><tr><th></th><th>Service</th><th>Price</th><th>Website</th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">No services yet. Add the first one below.</div>'}</div>
<div class="panel" style="margin-top:18px;max-width:640px"><h2>Add a service</h2>${serviceForm('/admin/services', {}, 'Add service', true)}</div>`;
  return page(o, 'Services', 'svc', content);
}
export function serviceEditPage(o, s) {
  const content = `${MODULE_CSS}<h1>${esc(s.name)}</h1><p class="sub"><a href="/admin/services">&larr; All services</a></p>
<div class="row2"><div class="panel"><h2>Edit</h2>${serviceForm(`/admin/services/${encodeURIComponent(s.id)}`, s)}</div>
<div><div class="panel"><h2>Picture</h2><p class="sub">Upload a PNG, JPG or WebP picture (up to 2 MB). It is shown on the service card.</p>${s.imageUrl ? `<p><img class="thumb" style="width:120px;height:75px;object-fit:cover" src="${esc(s.imageUrl)}" alt=""></p>` : ''}
<form method="post" action="/admin/services/${encodeURIComponent(s.id)}/image" enctype="multipart/form-data"><div class="f"><input type="file" name="picture" accept="image/png,image/jpeg,image/webp" required></div><button class="btn2" type="submit">Upload picture</button></form></div>
<div class="panel" style="margin-top:18px"><h2>Delete</h2><p class="sub">Removes the service from the website and from every cart. Past orders keep their record. To only hide it, untick "Shown on the website" instead.</p>
<form method="post" action="/admin/services/${encodeURIComponent(s.id)}/delete" data-confirm="Delete this service for good?"><button class="btn2 danger" type="submit">Delete service</button></form></div></div></div>${CONFIRM}`;
  return page(o, s.name, 'svc', content);
}

// ---------- plan prices + UPI settings ----------
export function shopSettingsPage(o, { plans, pay, isOwner }) {
  const planForm = (p) => `<form method="post" action="/admin/shop-settings/plans/${p.plan}" class="panel" style="margin-bottom:12px"><h2>${esc(p.label)} subscription <small>(${p.durationDays} days)</small></h2>
<div class="f"><label for="price-${p.plan}">Price (₹)</label><input id="price-${p.plan}" name="price" type="number" min="0" max="1000000" step="1" value="${p.price}" required></div>
<div class="f row"><input id="act-${p.plan}" name="active" type="checkbox" value="1"${p.active ? ' checked' : ''}><label for="act-${p.plan}">Available to buy</label></div>
${p.price > 0 ? '' : '<p class="note">No price set yet, so customers cannot buy this plan.</p>'}<button class="btn2" type="submit">Save ${esc(p.label.toLowerCase())} plan</button></form>`;
  const upi = isOwner
    ? `<form method="post" action="/admin/shop-settings/upi" class="panel" style="margin-bottom:12px"><h2>Who gets paid</h2>
<div class="f"><label for="payeeName">Account holder name (shown at checkout)</label><input id="payeeName" name="payeeName" value="${esc(pay.payeeName)}" maxlength="80"></div>
<div class="f"><label for="upiId">UPI ID (shown at checkout, optional)</label><input id="upiId" name="upiId" value="${esc(pay.upiId)}" maxlength="80" placeholder="name@bank"></div><button class="btn2" type="submit">Save</button></form>
<form method="post" action="/admin/shop-settings/qr" enctype="multipart/form-data" class="panel"><h2>UPI QR code image</h2>
${pay.hasQr ? '<p class="sub">Customers see this at checkout. Scan it yourself once to be sure it is your account.</p><img class="qr" src="/admin/shop-settings/qr" alt="Current UPI QR code">' : '<p class="note">No QR image uploaded yet, so customers cannot pay until you add one.</p>'}
<div class="f" style="margin-top:12px"><label for="qr">${pay.hasQr ? 'Replace with a new image' : 'Upload your QR image'} (PNG, JPG or WebP, up to 2 MB)</label><input id="qr" name="qr" type="file" accept="image/png,image/jpeg,image/webp" required></div><button class="btn2" type="submit">Upload QR</button></form>`
    : `<div class="panel"><h2>Payment details</h2><p class="sub">Only an owner can change who gets paid.</p>${pay.hasQr ? '<img class="qr" src="/admin/shop-settings/qr" alt="UPI QR code">' : '<p class="note">No QR image uploaded yet.</p>'}</div>`;
  const content = `${MODULE_CSS}<h1>Plans &amp; payment settings</h1><p class="sub">Set the weekly and monthly prices, and the UPI QR code customers pay to.</p>
<div class="row2"><div>${plans.map(planForm).join('')}</div><div>${upi}</div></div>`;
  return page(o, 'Plans & payment settings', 'shopset', content);
}

// ---------- customers (with subscription and orders) ----------
export function customersWithShopPage(o, customers, q) {
  const rows = customers.map((c) => `<tr><td><strong>${esc(c.name)}</strong>${c.disabled ? ' <span class="st bad">disabled</span>' : ''}<br><small>${esc(c.email)}</small></td><td>${esc(c.mobile)}${contactLinks({ mobile: c.mobile, email: '' })}</td><td>${esc(c.location)}</td>
<td>${c.activePlan ? `<span class="st ok">${esc(c.activePlan)}</span>` : '<small>none</small>'}</td><td>${c.orderCount}</td><td>${esc(when(c.createdAt))}</td><td>${esc(c.lastLoginAt ? when(c.lastLoginAt) : 'Never')}</td><td>${c.disabled ? '' : `<form class="inline" method="post" action="/admin/customers/${c.id}/reset-link" data-confirm="Make a password reset link for ${esc(c.name).replace(/"/g, '')}?"><button class="btn2 ghost" type="submit">Reset link</button></form>`}</td></tr>`).join('');
  const content = `<h1>Customers</h1><p class="sub">Everyone who signed up on the website, with their current subscription and number of orders. Passwords are never shown.</p>
<form class="tools" method="get" action="/admin/customers"><input name="q" value="${esc(q)}" placeholder="Search name, email, mobile or address" aria-label="Search"><button class="btn2" type="submit">Search</button></form>
<p class="sub">${customers.length} shown</p>
<div class="wrap">${customers.length ? `<table style="min-width:860px"><thead><tr><th>Customer</th><th>Mobile</th><th>Address / location</th><th>Subscription</th><th>Orders</th><th>Signed up</th><th>Last login</th><th>Password</th></tr></thead><tbody>${rows}</tbody></table>` : `<div class="empty">${q ? 'No customers match your search.' : 'No sign-ups yet.'}</div>`}</div>${CONFIRM}`;
  return page(o, 'Customers', 'cust', content);
}

// Shown once, right after the link is made. The link is not stored anywhere readable: only a hash of it is kept.
export function customerResetLinkPage(o, c, link) {
  const d = phoneDigits(c.mobile);
  const text = `Hello ${c.name}, use this link to set a new Helppora password. It works once and for 30 minutes: ${link}`;
  const content = `<h1>Reset link for ${esc(c.name)}</h1><p class="sub"><a href="/admin/customers">&larr; Customers</a></p>
<div class="card"><p>Send this link to <strong>${esc(c.name)}</strong> (${esc(c.mobile)}). It works <strong>once</strong> and for <strong>30 minutes</strong>. Their old password stops working as soon as they set a new one.</p>
<p><input id="rl" readonly value="${esc(link)}" style="width:100%" aria-label="Reset link"></p>
<p>${d ? `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${d}?text=${encodeURIComponent(text)}">Send on WhatsApp</a> ` : ''}<button class="btn2" type="button" id="cp">Copy link</button></p>
<p class="sub">This page will not show the link again. Make a new one if it is lost.</p></div>
<script>document.getElementById('cp').addEventListener('click',function(){var i=document.getElementById('rl');i.select();try{navigator.clipboard.writeText(i.value)}catch(e){document.execCommand('copy')}this.textContent='Copied'})</script>`;
  return page(o, 'Reset link', 'cust', content);
}
