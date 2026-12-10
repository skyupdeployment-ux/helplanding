import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../api';
import UseLocation from './UseLocation.jsx';

// Same rules as the server, so people get instant feedback.
function validate(mode, f) {
  const e = {};
  if (mode === 'forgot') {
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Enter a valid email address.';
    return e;
  }
  if (mode === 'signup') {
    if (f.name.trim().length < 2) e.name = 'Enter your full name.';
    if (!/^[6-9]\d{9}$/.test(f.mobile.replace(/[\s-]/g, ''))) e.mobile = 'Enter a valid 10-digit mobile number.';
    if (f.location.trim().length < 3) e.location = 'Enter your address or area.';
  }
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Enter a valid email address.';
  if (mode === 'signup' ? f.password.length < 10 : !f.password) e.password = mode === 'signup' ? 'Use at least 10 characters.' : 'Enter your password.';
  return e;
}

function Field({ id, label, error, children }) {
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {error && <span className="field-error" role="alert">{error}</span>}
    </div>
  );
}

// New customers sign up (we collect their details once); returning customers log in.
// `service` is the service they were trying to add, if any: after signing in they go straight to it.
export default function AuthModal({ initialMode = 'signup', service, message = '', onSuccess, onClose }) {
  const [mode, setMode] = useState(initialMode);
  const [form, setForm] = useState({ name: '', email: '', mobile: '', location: '', password: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null); // set after a reset link was asked for: { delivery: 'email' | 'manual' }
  const dialogRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  });

  // Focus the dialog only once when it opens (not after every keystroke, which kicked the cursor out of the field).
  useEffect(() => { dialogRef.current?.focus(); }, []);

  const set = (k) => (e) => {
    setForm({ ...form, [k]: e.target.value });
    if (errors[k]) setErrors({ ...errors, [k]: undefined });
  };
  const switchTo = (m) => { setMode(m); setErrors({}); setServerError(''); setSent(null); };

  const submit = async (e) => {
    e.preventDefault();
    const found = validate(mode, form);
    setErrors(found);
    setServerError('');
    if (Object.keys(found).length) {
      document.querySelector('.auth-modal .has-error input')?.focus();
      return;
    }
    setBusy(true);
    if (mode === 'forgot') {
      try {
        setSent(await api.forgotPassword(form.email.trim()));
      } catch (err) {
        if (err.errors) setErrors(err.errors);
        setServerError(err.message || 'Something went wrong. Please try again.');
      }
      setBusy(false);
      return;
    }
    try {
      const { user } = mode === 'signup'
        ? await api.signup({ name: form.name, email: form.email, mobile: form.mobile, location: form.location, password: form.password })
        : await api.login({ email: form.email, password: form.password });
      onSuccess(user);
    } catch (err) {
      if (err.errors) setErrors(err.errors);
      if (err.code === 'exists') setMode('login');
      setServerError(err.message || 'Something went wrong. Please try again.');
      setBusy(false);
    }
  };

  const signup = mode === 'signup';
  const forgot = mode === 'forgot';
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title" tabIndex={-1} ref={dialogRef}>
        <button className="modal-close" onClick={onClose} aria-label="Close" disabled={busy}><X size={20} /></button>

        <h2 id="auth-title">{forgot ? 'Forgot your password?' : signup ? 'Create your account' : 'Welcome back'}</h2>
        {forgot ? (sent ? (
          <>
            <p className="auth-note" role="status">
              {sent.delivery === 'email'
                ? 'If there is an account for that email, we have sent a link to set a new password. It works once and for 30 minutes. Please also check your spam folder.'
                : 'We have received your request. Helppora will send you a link to set a new password on your mobile number (WhatsApp) shortly.'}
            </p>
            <button type="button" className="btn btn-primary btn-block" onClick={() => switchTo('login')}>Back to log in</button>
          </>
        ) : <p className="auth-note">Enter the email you signed up with. We will help you set a new password.</p>) : null}
        {!forgot && <p className="auth-note">
          {message ? <>{message} </> : null}
          {service ? <>To book <strong>{service.name}</strong>, </> : null}
          {signup
            ? `${service ? 'create' : 'Create'} a free account. We save your details once, so every booking after this is pre-filled.`
            : `${service ? 'log' : 'Log'} in to continue. Your saved details will be filled in for you.`}
        </p>}

        {!(forgot && sent) && <form onSubmit={submit} noValidate>
          <div className="form-grid">
            {signup && (
              <Field id="a-name" label="Full name" error={errors.name}>
                <input id="a-name" value={form.name} onChange={set('name')} autoComplete="name" placeholder="Your full name" />
              </Field>
            )}
            <Field id="a-email" label="Email" error={errors.email}>
              <input id="a-email" type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@example.com" />
            </Field>
            {signup && (
              <>
                <Field id="a-mobile" label="Mobile number" error={errors.mobile}>
                  <input id="a-mobile" value={form.mobile} onChange={set('mobile')} inputMode="numeric" autoComplete="tel-national" maxLength={13} placeholder="10-digit number" />
                </Field>
                <Field id="a-location" label="Address / location" error={errors.location}>
                  <input id="a-location" value={form.location} onChange={set('location')} autoComplete="street-address" placeholder="Area, city or address" />
                  <UseLocation onFill={(v) => { setForm((f) => ({ ...f, location: v })); setErrors((er) => ({ ...er, location: undefined })); }} />
                </Field>
              </>
            )}
            {!forgot && (
              <Field id="a-password" label="Password" error={errors.password}>
                <input id="a-password" type="password" value={form.password} onChange={set('password')} autoComplete={signup ? 'new-password' : 'current-password'} placeholder={signup ? 'At least 10 characters' : 'Your password'} maxLength={200} />
                {!signup && <button type="button" className="link-btn forgot-link" onClick={() => switchTo('forgot')} disabled={busy}>Forgot password?</button>}
              </Field>
            )}
          </div>

          {serverError && <p className="form-error" role="alert">{serverError}</p>}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Please wait…' : forgot ? 'Send me a reset link' : signup ? 'Sign up and continue' : 'Log in and continue'}
          </button>
        </form>}

        <p className="auth-switch">
          {forgot ? 'Remembered it?' : signup ? 'Already have an account?' : 'New to Helppora?'}{' '}
          <button type="button" className="link-btn" onClick={() => switchTo(forgot || signup ? 'login' : 'signup')} disabled={busy}>
            {forgot ? 'Log in' : signup ? 'Log in' : 'Sign up'}
          </button>
        </p>
      </div>
    </div>
  );
}
