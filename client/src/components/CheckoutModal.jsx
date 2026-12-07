import { useEffect, useState } from 'react';
import { X, Clock } from 'lucide-react';
import { api, rupees } from '../api';
import { useModal } from '../useModal.js';
import PaymentPanel from './PaymentPanel.jsx';
import UseLocation from './UseLocation.jsx';

const dateText = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

// One checkout for all three things a customer can pay for:
//  kind 'order'         the cart (delivery details, then UPI QR)
//  kind 'subscription'  a weekly or monthly plan (straight to UPI QR)
//  kind 'payment'       an existing unpaid order or plan, to pay or to fix a rejected reference
export default function CheckoutModal({ kind, user, cart, plan, existing, onClose, onChanged, onAuthLost, onOpenAccount }) {
  const [step, setStep] = useState(kind === 'order' ? 'details' : kind === 'subscription' ? 'starting' : 'pay');
  const [payment, setPayment] = useState(existing ? { id: existing.paymentId, amount: existing.amount } : null);
  const [ref, setRef] = useState(existing?.reference || '');
  const [lines, setLines] = useState(existing?.lines || []);
  const [title, setTitle] = useState(existing?.title || 'Complete your payment');
  const [form, setForm] = useState({ name: user?.name || '', mobile: user?.mobile || '', location: user?.location || '', notes: '' });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialogRef = useModal(onClose, busy);

  // Subscriptions start as soon as the window opens: the server creates (or reuses) the pending plan and its payment.
  useEffect(() => {
    if (kind !== 'subscription') return;
    api.subscribe(plan.plan)
      .then((r) => {
        const s = r.subscription;
        setPayment({ id: r.paymentId, amount: s.price });
        setRef(`${s.label} subscription`);
        setTitle(`${s.label} subscription`);
        setLines([['Plan', `${s.label} subscription`], ['Duration', `${s.durationDays} days from verification`]]);
        setStep('pay');
        onChanged();
      })
      .catch((e) => { if (e.status === 401) onAuthLost(); else { setFormError(e.message || 'Could not start the subscription.'); setStep('failed'); } });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); if (errors[k]) setErrors({ ...errors, [k]: undefined }); };

  const submitDetails = async (e) => {
    e.preventDefault();
    const found = {};
    if (form.name.trim().length < 2) found.name = 'Enter your full name.';
    if (!/^[6-9]\d{9}$/.test(form.mobile.replace(/[\s-]/g, ''))) found.mobile = 'Enter a valid 10-digit mobile number.';
    if (form.location.trim().length < 3) found.location = 'Enter the address where you need the service.';
    setErrors(found); setFormError('');
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const o = await api.placeOrder(form);
      setPayment({ id: o.paymentId, amount: o.total });
      setRef(`order ${o.orderId}`);
      setTitle(`Pay for order ${o.orderId}`);
      setLines([...cart.items.map((i) => [`${i.name} × ${i.quantity}`, rupees(i.lineTotal)]), ['Convenience fee', rupees(cart.convenienceFee)]]);
      setStep('pay');
      onChanged();
    } catch (err) {
      if (err.status === 401) return onAuthLost();
      if (err.errors) setErrors(err.errors);
      if (err.code === 'empty_cart') onChanged();
      setFormError(err.message || 'Could not place your order. Please try again.');
    } finally { setBusy(false); }
  };

  const Err = ({ k }) => (errors[k] ? <span className="field-error" role="alert">{errors[k]}</span> : null);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal checkout-modal" role="dialog" aria-modal="true" aria-labelledby="co-title" tabIndex={-1} ref={dialogRef}>
        <button className="modal-close" onClick={onClose} aria-label="Close" disabled={busy}><X size={20} /></button>

        {step === 'details' && (
          <form onSubmit={submitDetails} noValidate>
            <h2 id="co-title" className="step-title">Checkout</h2>
            {!cart.items.length ? (
              <div className="notice"><p>Your cart is empty.</p><button type="button" className="btn btn-ghost" onClick={onClose}>Back to services</button></div>
            ) : (
              <>
                <div className="summary">
                  <h3>Your services</h3>
                  {cart.items.map((i) => <div className="sum-row" key={i.serviceId}><span>{i.name} × {i.quantity}</span><span>{rupees(i.lineTotal)}</span></div>)}
                  <div className="sum-row"><span>Convenience fee</span><span>{rupees(cart.convenienceFee)}</span></div>
                  <hr />
                  <div className="sum-row strong"><span>Total</span><span>{rupees(cart.total)}</span></div>
                </div>
                <p className="prefill-note">Where should we come? These are filled in from your account; change them only if needed.</p>
                <div className="form-grid">
                  <div className={`field ${errors.name ? 'has-error' : ''}`}><label htmlFor="c-name">Your name</label><input id="c-name" value={form.name} onChange={set('name')} autoComplete="name" /><Err k="name" /></div>
                  <div className={`field ${errors.mobile ? 'has-error' : ''}`}><label htmlFor="c-mobile">Mobile number</label><input id="c-mobile" value={form.mobile} onChange={set('mobile')} inputMode="numeric" autoComplete="tel-national" maxLength={13} /><Err k="mobile" /></div>
                  <div className={`field ${errors.location ? 'has-error' : ''}`}><label htmlFor="c-loc">Address</label><textarea id="c-loc" rows={2} value={form.location} onChange={set('location')} autoComplete="street-address" />
                    <UseLocation onFill={(v) => { setForm((f) => ({ ...f, location: v })); setErrors((er) => ({ ...er, location: undefined })); }} /><Err k="location" /></div>
                  <div className="field"><label htmlFor="c-notes">Anything we should know? <span className="opt">(optional)</span></label><textarea id="c-notes" rows={2} maxLength={500} value={form.notes} onChange={set('notes')} /></div>
                </div>
                {formError && <p className="form-error" role="alert">{formError}</p>}
                <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? <><span className="spinner" aria-hidden="true" /> Placing order…</> : `Continue to payment · ${rupees(cart.total)}`}</button>
              </>
            )}
          </form>
        )}

        {step === 'starting' && <div className="center-state"><span className="spinner dark" aria-hidden="true" /><h2 id="co-title" className="step-title">Starting your subscription…</h2></div>}

        {step === 'failed' && (
          <div className="center-state"><h2 id="co-title" className="step-title">We could not start that</h2><p className="form-error" role="alert">{formError}</p><button className="btn btn-primary" onClick={onClose}>Close</button></div>
        )}

        {step === 'pay' && payment && (
          <>
            <h2 id="co-title" className="step-title">{title}</h2>
            <PaymentPanel payment={payment} reference={ref} lines={lines.length ? lines : [['For', ref]]} onAuthLost={onAuthLost} onSubmitted={() => { setStep('submitted'); onChanged(); }} onVerified={() => { onChanged(); onClose(); onOpenAccount(); }} />
          </>
        )}

        {step === 'submitted' && (
          <div className="result" aria-live="polite">
            <span className="result-mark wait" aria-hidden="true"><Clock size={34} strokeWidth={2.4} /></span>
            <h2 id="co-title">Payment details received</h2>
            <p className="result-sub">Thank you{user?.name ? `, ${user.name.split(' ')[0]}` : ''}. Helppora will check the payment for {ref} and confirm it shortly. It is not marked as paid until then.</p>
            <div className="summary"><div className="sum-row"><span>Amount</span><span>{rupees(payment.amount)}</span></div><div className="sum-row"><span>Status</span><span className="status wait">Awaiting verification</span></div></div>
            <div className="btn-pair">
              <button className="btn btn-primary" onClick={() => { onClose(); onOpenAccount(); }}>Track status</button>
              <button className="btn btn-ghost" onClick={onClose}>Close</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
