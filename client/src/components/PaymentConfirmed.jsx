import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { api, rupees } from '../api';
import { useModal } from '../useModal.js';

const seenKey = (email) => `hp_confirmed_seen_${email}`;
const readSeen = (email) => { try { return JSON.parse(localStorage.getItem(seenKey(email)) || '[]'); } catch { return []; } };
const writeSeen = (email, ids) => { try { localStorage.setItem(seenKey(email), JSON.stringify(ids.slice(-200))); } catch { /* storage unavailable: the pop-up may show again, which is harmless */ } };

// Tells a signed-in customer "Payment successful, booking confirmed" once Helppora has verified a payment.
// It checks quietly every 15 seconds, so the customer does not need to reload the page.
export default function PaymentConfirmed({ user, onViewAccount }) {
  const [items, setItems] = useState([]);
  const stop = useRef(false);

  useEffect(() => {
    stop.current = false;
    const check = async () => {
      try {
        const [o, s] = await Promise.all([api.getOrders(), api.getSubscriptions()]);
        const found = [
          ...(o.orders || []).filter((x) => x.paymentState === 'Verified').map((x) => ({ key: `o:${x.orderId}`, title: `Order ${x.orderId}`, detail: x.items.map((i) => `${i.name} × ${i.quantity}`).join(', '), amount: x.total })),
          ...(s.subscriptions || []).filter((x) => x.status === 'Active').map((x) => ({ key: `s:${x.id}`, title: `${x.label} subscription`, detail: x.expiryDate ? `Valid until ${new Date(x.expiryDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : '', amount: x.price })),
        ];
        const seen = readSeen(user.email);
        const fresh = found.filter((f) => !seen.includes(f.key));
        if (!stop.current && fresh.length) setItems(fresh);
      } catch { /* not signed in any more, or offline: try again next time */ }
    };
    check();
    const t = setInterval(check, 15000);
    return () => { stop.current = true; clearInterval(t); };
  }, [user.email]);

  const close = () => { writeSeen(user.email, [...readSeen(user.email), ...items.map((i) => i.key)]); setItems([]); };
  if (!items.length) return null;
  return <Popup items={items} onClose={close} onView={() => { close(); onViewAccount(); }} />;
}

function Popup({ items, onClose, onView }) {
  const ref = useModal(onClose);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal confirmed-modal" role="dialog" aria-modal="true" aria-labelledby="conf-title" tabIndex={-1} ref={ref}>
        <button className="modal-close" onClick={onClose} aria-label="Close"><X size={20} /></button>
        <div className="confirmed-icon" aria-hidden="true"><CheckCircle2 size={56} strokeWidth={2} /></div>
        <h2 id="conf-title" className="step-title confirmed-title">Payment successful</h2>
        <p className="confirmed-sub">Your booking is confirmed. Thank you!</p>
        <ul className="confirmed-list">
          {items.map((i) => (
            <li key={i.key}><div><strong>{i.title}</strong>{i.detail && <span>{i.detail}</span>}</div><b>{rupees(i.amount)}</b></li>
          ))}
        </ul>
        <button className="btn btn-primary" style={{ width: '100%' }} onClick={onView}>View my account</button>
      </div>
    </div>
  );
}
