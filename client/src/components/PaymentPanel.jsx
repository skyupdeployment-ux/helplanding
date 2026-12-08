import { useEffect, useState } from 'react';
import { Copy, Check, Clock, Smartphone, MessageCircle } from 'lucide-react';
import { api, rupees } from '../api';
import { whatsappLink } from '../config.js';

const UTR = /^[A-Za-z0-9]{10,30}$/;

// UPI QR payment. The customer scans the QR, pays, and types the reference number.
// "I have completed the payment" only sends the reference to Helppora: nothing is marked paid until an admin verifies it.
export default function PaymentPanel({ payment, reference, lines, onSubmitted, onVerified, onAuthLost }) {
  const [info, setInfo] = useState(null);
  const [infoError, setInfoError] = useState('');
  const [qrFailed, setQrFailed] = useState(false);
  const [utr, setUtr] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [dynQr, setDynQr] = useState(''); // QR picture made here with the amount filled in

  useEffect(() => { api.getPaymentInfo().then(setInfo).catch((e) => { if (e.status === 401) onAuthLost?.(); else setInfoError(e.message); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    const clean = utr.replace(/\s+/g, '');
    if (!UTR.test(clean)) { setError('Enter the UPI reference number (UTR) shown in your payment app. It is usually 12 digits.'); return; }
    setBusy(true); setError('');
    try {
      await api.claimPayment(payment.id, clean);
      onSubmitted();
    } catch (err) {
      if (err.status === 401) onAuthLost?.();
      // Sent twice, or already checked by Helppora: that is not an error for the customer, so say it positively.
      if (err.status === 409 && /already have your payment details/i.test(err.message || '')) { onSubmitted(); return; }
      if (err.status === 409 && /already verified/i.test(err.message || '') && onVerified) { onVerified(); return; }
      setError(err.errors?.utr || err.message || 'Could not send your payment details. Please try again.');
      setBusy(false);
    }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(info.upiId); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  };

  // With a UPI ID saved in admin, the QR is made for this exact payment, so the payment app opens with the amount already filled in.
  // Without one, the QR picture uploaded in admin is shown (it cannot carry an amount).
  const upiLink = info?.upiId ? `upi://pay?pa=${info.upiId.trim()}&pn=${encodeURIComponent(info.payeeName || 'Helppora')}&am=${Number(payment.amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(String(reference).slice(0, 60))}` : '';
  useEffect(() => {
    let off = false;
    if (!upiLink) { setDynQr(''); return undefined; }
    import('qrcode').then((m) => (m.default || m).toDataURL(upiLink, { width: 560, margin: 2, errorCorrectionLevel: 'M' })).then((u) => { if (!off) setDynQr(u); }).catch(() => { if (!off) setDynQr(''); });
    return () => { off = true; };
  }, [upiLink]);
  const qrOk = !!dynQr || (info?.hasQr && !qrFailed);

  return (
    <form onSubmit={submit} noValidate className="pay-panel">
      <div className="summary">
        <h3>Order summary</h3>
        {lines.map(([k, v]) => <div className="sum-row" key={k}><span>{k}</span><span>{v}</span></div>)}
        <hr />
        <div className="sum-row strong"><span>Amount to pay</span><span>{rupees(payment.amount)}</span></div>
      </div>

      {!info && !infoError && <p className="loading">Loading payment details…</p>}
      {infoError && <p className="form-error" role="alert">{infoError}</p>}

      {info && (
        <>
          <div className="qr-card">
            {qrOk ? (
              <>
                <img className="qr-img" src={dynQr || '/api/payments/qr'} alt={`UPI QR code. Scan it with any UPI app to pay ${rupees(payment.amount)}`} width="280" height="280" onError={() => { if (!dynQr) setQrFailed(true); }} />
                <p className="qr-caption">{dynQr ? `Scan with GPay, PhonePe, Paytm or any UPI app. The amount ${rupees(payment.amount)} fills in by itself.` : 'Scan with GPay, PhonePe, Paytm or any UPI app'}</p>
              </>
            ) : (
              <div className="qr-missing" role="alert">
                <p><strong>The payment QR code is not available right now.</strong></p>
                <p>Please contact Helppora to pay, quoting {reference}.</p>
                <a className="btn btn-whatsapp" href={whatsappLink(`Hello Helppora, I want to pay ${rupees(payment.amount)} for ${reference}.`)} target="_blank" rel="noopener noreferrer"><MessageCircle size={17} aria-hidden="true" /> WhatsApp Helppora</a>
              </div>
            )}
            {(info.payeeName || info.upiId) && (
              <dl className="payee">
                {info.payeeName && <><dt>Pay to</dt><dd>{info.payeeName}</dd></>}
                {info.upiId && <><dt>UPI ID</dt><dd>{info.upiId} <button type="button" className="link-btn" onClick={copy} aria-label="Copy UPI ID">{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</button></dd></>}
              </dl>
            )}
            {qrOk && upiLink && <a className="btn btn-ghost upi-open" href={upiLink}><Smartphone size={17} aria-hidden="true" /> Open my UPI app</a>}
          </div>

          {qrOk && (
            <>
              <ol className="pay-steps">
                <li>Scan the QR code and pay exactly <strong>{rupees(payment.amount)}</strong>.</li>
                <li>Copy the <strong>UPI reference number (UTR)</strong> from your payment app.</li>
                <li>Enter it below and press the button.</li>
              </ol>
              <div className={`field ${error ? 'has-error' : ''}`}>
                <label htmlFor="utr">UPI reference number (UTR)</label>
                <input id="utr" value={utr} onChange={(e) => { setUtr(e.target.value.replace(/[^A-Za-z0-9 ]/g, '').slice(0, 34)); setError(''); }} inputMode="text" autoComplete="off" placeholder="e.g. 336123456789" aria-describedby="utr-help" />
                <span id="utr-help" className="hint">Helppora checks this against its bank account before confirming.</span>
                {error && <span className="field-error" role="alert">{error}</span>}
              </div>
              <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                {busy ? <><span className="spinner" aria-hidden="true" /> Sending…</> : 'I have completed the payment'}
              </button>
              <p className="pay-note"><Clock size={15} aria-hidden="true" /> Your order or plan is confirmed only after Helppora verifies the payment.</p>
            </>
          )}
        </>
      )}
    </form>
  );
}
