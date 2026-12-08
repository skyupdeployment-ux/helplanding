import { useEffect, useState } from 'react';
import { X, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { api, rupees } from '../api';
import { useModal } from '../useModal.js';

const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const dayShort = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
const PAY_LABEL = { 'Awaiting Payment': ['Payment pending', 'wait'], 'Pending Verification': ['Verifying payment', 'wait'], Verified: ['Paid', 'ok'], Rejected: ['Payment rejected', 'fail'] };
const STATUS_CLASS = { Active: 'ok', Confirmed: 'ok', Completed: 'ok', 'In Progress': 'ok', Pending: 'wait', 'Pending Payment': 'wait', Expired: 'fail', Rejected: 'fail', Cancelled: 'fail' };

// "My account": current subscription and expiry date, every subscription and order, and a way to finish or fix a payment.
export default function AccountPanel({ user, subs, onClose, onPay, onAuthLost }) {
  const ref = useModal(onClose);
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.getOrders().then((r) => setOrders(r.orders)).catch((e) => { if (e.status === 401) onAuthLost(); else setError(e.message); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const active = subs?.active;
  // A renewal is queued after the plan that is running, so the plan is valid until the latest expiry of all active ones.
  const activeSubs = (subs?.subscriptions || []).filter((s) => s.status === 'Active');
  const paidOn = activeSubs.map((s) => s.createdAt).filter(Boolean).sort().slice(-1)[0]; // the day the latest plan was bought
  const validUntil = activeSubs.map((s) => s.expiryDate).filter(Boolean).sort().slice(-1)[0];
  const payBadge = (state) => { const [t, c] = PAY_LABEL[state] || ['Payment pending', 'wait']; return <span className={`status ${c}`}>{t}</span>; };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal account-modal" role="dialog" aria-modal="true" aria-labelledby="acc-title" tabIndex={-1} ref={ref}>
        <button className="modal-close" onClick={onClose} aria-label="Close"><X size={20} /></button>
        <h2 id="acc-title" className="step-title">My account</h2>
        <p className="acc-sub">{user.name} · {user.email}</p>

        <h3 className="acc-h">Subscription</h3>
        {active ? (
          <div className="active-sub"><ShieldCheck size={22} aria-hidden="true" /><div><strong>{active.label} plan is active</strong><span className="paid-line"><CheckCircle2 size={15} aria-hidden="true" /> Payment successful · booking confirmed</span><span>Last payment {day(paidOn || active.startDate)} · valid until {day(validUntil || active.expiryDate)}</span></div></div>
        ) : <p className="acc-empty">You have no active subscription. Choose a weekly or monthly plan on the page.</p>}
        {subs?.subscriptions?.filter((s) => s !== active).map((s) => (
          <div className="acc-row" key={s.id}>
            <div><strong>{s.label} subscription</strong><span>{rupees(s.price)}{s.createdAt ? ` · paid ${day(s.createdAt)}` : ''}{s.startDate && s.expiryDate ? ` · ${s.status === 'Expired' ? 'ran' : 'runs'} ${dayShort(s.startDate)} to ${dayShort(s.expiryDate)}` : ''}</span></div>
            <div className="acc-badges"><span className={`status ${STATUS_CLASS[s.status] || 'wait'}`}>{s.status}</span>
              {s.status === 'Active' && <span className="status ok">Payment successful</span>}
              {s.status === 'Pending' && (s.paymentState === 'Pending Verification' ? payBadge(s.paymentState) : <button className="btn btn-primary btn-sm" onClick={() => onPay({ paymentId: s.paymentId, amount: s.price, reference: `${s.label} subscription`, title: `${s.label} subscription`, lines: [['Plan', `${s.label} subscription`], ['Duration', `${s.durationDays} days from verification`]] })}>{s.paymentState === 'Rejected' ? 'Fix payment' : 'Pay now'}</button>)}
            </div>
          </div>
        ))}

        <h3 className="acc-h">Orders</h3>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!orders && !error && <p className="loading">Loading…</p>}
        {orders && !orders.length && <p className="acc-empty">No orders yet. Add a service to your cart to get started.</p>}
        {orders?.map((o) => (
          <div className="acc-row order" key={o.orderId}>
            <div>
              <strong>{o.orderId}</strong><span>{day(o.createdAt)} · {rupees(o.total)}</span>
              <span className="acc-items">{o.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}</span>
              {o.paymentState === 'Verified' && <span className="paid-line"><CheckCircle2 size={15} aria-hidden="true" /> Payment successful · booking confirmed</span>}
              {o.paymentState === 'Rejected' && <span className="acc-warn">Your payment details were not accepted. Please check the reference number and try again.</span>}
            </div>
            <div className="acc-badges">
              <span className={`status ${STATUS_CLASS[o.status] || 'wait'}`}>{o.status}</span>
              {payBadge(o.paymentState)}
              {o.paymentStatus !== 'Paid' && o.status !== 'Cancelled' && (o.paymentState === 'Awaiting Payment' || o.paymentState === 'Rejected') && o.paymentId && (
                <button className="btn btn-primary btn-sm" onClick={() => onPay({ paymentId: o.paymentId, amount: o.total, reference: `order ${o.orderId}`, title: `Pay for order ${o.orderId}`, lines: [...o.items.map((i) => [`${i.name} × ${i.quantity}`, rupees(i.unitPrice * i.quantity)]), ['Convenience fee', rupees(o.convenienceFee)]] })}>{o.paymentState === 'Rejected' ? 'Fix payment' : 'Pay now'}</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
