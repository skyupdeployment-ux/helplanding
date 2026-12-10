import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../api';
import { useModal } from '../useModal.js';

// Opened from the link in the reset message (address ends with ?reset=...). The customer chooses a new password and is signed in.
export default function ResetPasswordModal({ token, onDone, onClose, onAskAgain }) {
  const ref = useModal(onClose);
  const [state, setState] = useState('checking'); // checking | form | invalid
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    api.checkResetToken(token).then((r) => { if (!off) setState(r.valid ? 'form' : 'invalid'); }).catch(() => { if (!off) setState('invalid'); });
    return () => { off = true; };
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (pw.length < 10) return setError('Use at least 10 characters.');
    if (pw !== again) return setError('The two passwords are not the same.');
    setBusy(true);
    try {
      const { user } = await api.resetPassword(token, pw);
      onDone(user);
    } catch (err) {
      if (err.code === 'invalid') setState('invalid');
      else setError(err.message || 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal auth-modal" role="dialog" aria-modal="true" aria-labelledby="reset-title" tabIndex={-1} ref={ref}>
        <button className="modal-close" onClick={onClose} aria-label="Close" disabled={busy}><X size={20} /></button>
        <h2 id="reset-title">Set a new password</h2>
        {state === 'checking' && <p className="auth-note" role="status">Checking your link…</p>}
        {state === 'invalid' && (
          <>
            <p className="auth-note" role="alert">This link has expired or was already used. Please ask for a new one.</p>
            <button type="button" className="btn btn-primary btn-block" onClick={onAskAgain}>Ask for a new link</button>
          </>
        )}
        {state === 'form' && (
          <form onSubmit={submit} noValidate>
            <p className="auth-note">Choose a password with at least 10 characters. You will be logged in right after.</p>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="rp-1">New password</label>
                <input id="rp-1" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" maxLength={200} placeholder="At least 10 characters" autoFocus />
              </div>
              <div className="field">
                <label htmlFor="rp-2">Type it again</label>
                <input id="rp-2" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" maxLength={200} placeholder="Same password again" />
              </div>
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Please wait…' : 'Save password and log in'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
