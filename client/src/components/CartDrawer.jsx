import { Minus, Plus, Trash2, ShoppingBag, X, CalendarDays } from 'lucide-react';
import { rupees } from '../api';
import { serviceIcons } from '../icons.jsx';
import { useModal } from '../useModal.js';

function Thumb({ item }) {
  const Icon = serviceIcons[item.serviceId] || serviceIcons.miscellaneous;
  return item.imageUrl
    ? <img className="cart-thumb" src={item.imageUrl} alt="" width="64" height="64" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
    : <span className="cart-thumb cart-thumb-icon" aria-hidden="true"><Icon size={22} strokeWidth={1.7} /></span>;
}

export default function CartDrawer({ cart, busyId, loading, pendingSubs, onClose, onQty, onRemove, onCheckout, onPaySub }) {
  const ref = useModal(onClose);
  const empty = !cart.items.length;
  return (
    <div className="overlay drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title" tabIndex={-1} ref={ref}>
        <header className="drawer-head">
          <h2 id="cart-title">Your cart{cart.count ? <span className="count-pill">{cart.count}</span> : null}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close cart"><X size={20} /></button>
        </header>

        <div className="drawer-body">
          {pendingSubs.map((s) => (
            <div className="cart-sub" key={s.id}>
              <span className="cart-sub-icon" aria-hidden="true"><CalendarDays size={20} /></span>
              <div><strong>{s.label} subscription</strong><span>{rupees(s.price)} · {s.durationDays} days · awaiting payment</span></div>
              <button type="button" className="btn btn-primary" onClick={() => onPaySub(s)}>Pay now</button>
            </div>
          ))}

          {loading && empty && <p className="drawer-empty">Loading your cart…</p>}
          {!loading && empty && (
            <div className="drawer-empty">
              <ShoppingBag size={40} strokeWidth={1.4} aria-hidden="true" />
              <p>Your cart is empty.</p>
              <button type="button" className="btn btn-ghost" onClick={onClose}>Browse services</button>
            </div>
          )}

          {!empty && (
            <ul className="cart-list">
              {cart.items.map((i) => (
                <li key={i.serviceId} className="cart-line">
                  <Thumb item={i} />
                  <div className="cart-info">
                    <strong>{i.name}</strong>
                    <span>{rupees(i.unitPrice)} each</span>
                    <div className="qty" role="group" aria-label={`Quantity of ${i.name}`}>
                      <button type="button" onClick={() => onQty(i.serviceId, i.quantity - 1)} disabled={busyId === i.serviceId} aria-label={i.quantity === 1 ? `Remove ${i.name}` : `Decrease quantity of ${i.name}`}><Minus size={15} /></button>
                      <output aria-live="polite">{i.quantity}</output>
                      <button type="button" onClick={() => onQty(i.serviceId, i.quantity + 1)} disabled={busyId === i.serviceId || i.quantity >= 20} aria-label={`Increase quantity of ${i.name}`}><Plus size={15} /></button>
                    </div>
                  </div>
                  <div className="cart-end">
                    <strong>{rupees(i.lineTotal)}</strong>
                    <button type="button" className="icon-btn danger" onClick={() => onRemove(i.serviceId)} disabled={busyId === i.serviceId} aria-label={`Remove ${i.name} from cart`}><Trash2 size={17} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {!empty && (
          <footer className="drawer-foot">
            <div className="sum-row"><span>Subtotal</span><span>{rupees(cart.subtotal)}</span></div>
            <div className="sum-row"><span>Convenience fee</span><span>{rupees(cart.convenienceFee)}</span></div>
            <div className="sum-row strong"><span>Total</span><span>{rupees(cart.total)}</span></div>
            <button type="button" className="btn btn-primary btn-block" onClick={onCheckout}>Checkout</button>
          </footer>
        )}
      </aside>
    </div>
  );
}
