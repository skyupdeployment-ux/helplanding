import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { useCart } from './cart.js';
import Logo from './components/Logo.jsx';
import ActionBar from './components/ActionBar.jsx';
import ManagerSection from './components/ManagerSection.jsx';
import BookingForm from './components/BookingForm.jsx';
import BookingModal from './components/BookingModal.jsx';
import AuthModal from './components/AuthModal.jsx';
import ResetPasswordModal from './components/ResetPasswordModal.jsx';
import AccountBar from './components/AccountBar.jsx';
import Chatbot from './components/Chatbot.jsx';
import Footer from './components/Footer.jsx';
import SubscriptionSection from './components/SubscriptionSection.jsx';
import CartDrawer from './components/CartDrawer.jsx';
import CheckoutModal from './components/CheckoutModal.jsx';
import AccountPanel from './components/AccountPanel.jsx';
import PaymentConfirmed from './components/PaymentConfirmed.jsx';
import Toasts, { useToasts } from './components/Toasts.jsx';

export default function App() {
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null); // old booking popup (only used when the shop is off, i.e. no database)
  const [chatOpen, setChatOpen] = useState(false);
  // Customer account state. enabled=false (no database) means everyone books as a guest, like before.
  const [auth, setAuth] = useState({ ready: false, enabled: false, user: null });
  const [authModal, setAuthModal] = useState(null); // { mode, pending, message, then }
  // The link in a password reset message ends with ?reset=<code>. Keep the code, and take it out of the address bar at once.
  const [resetToken, setResetToken] = useState(() => { try { return new URLSearchParams(window.location.search).get('reset') || ''; } catch { return ''; } });
  useEffect(() => { if (resetToken) window.history.replaceState({}, '', window.location.pathname + window.location.hash); }, [resetToken]);

  // Shop state
  const [plans, setPlans] = useState([]);
  const [subs, setSubs] = useState({ subscriptions: [], active: null });
  const [cartOpen, setCartOpen] = useState(false);
  const [checkout, setCheckout] = useState(null); // { kind: 'order' } | { kind: 'subscription', plan } | { kind: 'payment', existing }
  const [accountOpen, setAccountOpen] = useState(false);
  const toasts = useToasts();

  const loadAuth = () =>
    api.me()
      .then((r) => { const a = { ready: true, enabled: Boolean(r.enabled), user: r.user || null }; setAuth(a); return a; })
      .catch(() => { const a = { ready: true, enabled: false, user: null }; setAuth(a); return a; });
  useEffect(() => { loadAuth(); }, []);

  const load = () => {
    setError('');
    api
      .getServices()
      .then(setCatalog)
      .catch((e) => setError(e.message || 'Could not load services. Please try again.'));
  };
  useEffect(load, []);

  const shop = Boolean(catalog?.shop);
  const loadPlans = useCallback(() => api.getPlans().then((r) => setPlans(r.plans)).catch(() => {}), []);
  const loadSubs = useCallback(() => api.getSubscriptions().then(setSubs).catch(() => {}), []);
  useEffect(() => { if (shop) loadPlans(); }, [shop, loadPlans]);
  useEffect(() => { if (shop && auth.user) loadSubs(); else setSubs({ subscriptions: [], active: null }); }, [shop, auth.user?.email, loadSubs]); // eslint-disable-line react-hooks/exhaustive-deps

  // A shop request was refused because the session ended: ask them to log in again.
  const authLost = useCallback(() => {
    setAuth((a) => ({ ...a, user: null }));
    setCheckout(null); setAccountOpen(false); setCartOpen(false);
    setAuthModal({ mode: 'login', pending: null, message: 'Your session ended.', then: null });
  }, []);

  const cart = useCart({ user: auth.user, services: catalog?.services, fee: catalog?.convenienceFee ?? 0, onAuthLost: authLost });

  const closeChat = useCallback(() => setChatOpen(false), []);

  // ----- old flow (no database): every way of adding a service opens the booking popup, after sign-up when accounts are on -----
  const requestService = async (service) => {
    if (!service) return;
    const a = auth.ready ? auth : await loadAuth();
    if (a.enabled && !a.user) setAuthModal({ mode: 'signup', pending: service });
    else setSelected(service);
  };

  // ----- shop flow: one click puts the service in the cart. Nothing to fill in. -----
  const addService = async (service) => {
    if (!service) return;
    try {
      await cart.add(service);
      toasts.push(`${service.name} added to your cart`, 'success', { label: 'View cart', onClick: () => setCartOpen(true) });
    } catch (e) {
      if (e?.status !== 401) toasts.push(e?.message || 'Could not add that to your cart. Please try again.', 'error');
    }
  };
  const changeQty = async (id, q) => { try { await cart.setQuantity(id, q); } catch (e) { if (e?.status !== 401) toasts.push(e?.message || 'Could not update your cart.', 'error'); } };
  const removeLine = async (id) => {
    const name = cart.cart.items.find((i) => i.serviceId === id)?.name;
    try { await cart.remove(id); if (name) toasts.push(`${name} removed from your cart`); } catch (e) { if (e?.status !== 401) toasts.push(e?.message || 'Could not update your cart.', 'error'); }
  };

  const onSelectService = shop ? addService : requestService;
  const openService = (id) => onSelectService(catalog?.services.find((x) => x.id === id));

  const startCheckout = () => {
    if (!auth.user) { setCartOpen(false); setAuthModal({ mode: 'signup', pending: null, message: 'To check out,', then: 'cart' }); return; }
    setCartOpen(false);
    setCheckout({ kind: 'order' });
  };
  const choosePlan = async (p) => {
    if (!auth.user) { setAuthModal({ mode: 'signup', pending: null, message: `To subscribe to the ${p.label} plan,`, then: { plan: p } }); return; }
    // A payment for this plan is already waiting for Helppora to verify. Paying again would not be recorded, so do not open the QR again.
    if ((subs.subscriptions || []).some((x) => x.plan === p.plan && x.status === 'Pending' && x.paymentState === 'Pending Verification')) {
      toasts.push(`Your ${p.label} payment was received and is being verified. Please do not pay again.`);
      setAccountOpen(true);
      return;
    }
    setCheckout({ kind: 'subscription', plan: p });
  };
  const payExisting = (existing) => { setAccountOpen(false); setCartOpen(false); setCheckout({ kind: 'payment', existing }); };
  const pendingSubs = (subs.subscriptions || []).filter((s) => s.status === 'Pending' && s.paymentState !== 'Pending Verification');

  const onAuthed = (user) => {
    setAuth({ ready: true, enabled: true, user });
    const m = authModal;
    setAuthModal(null);
    if (m?.pending) setSelected(m.pending); // old flow: carry on to the service they picked
    if (m?.then === 'cart') setCartOpen(true);
    else if (m?.then?.plan) setCheckout({ kind: 'subscription', plan: m.then.plan });
  };
  const logout = async () => {
    await api.logout().catch(() => {});
    setSelected(null); setCartOpen(false); setCheckout(null); setAccountOpen(false);
    setAuth((a) => ({ ...a, user: null }));
  };
  // The session ended while a booking was open: ask them to log in again, then bring the service back.
  const sessionEnded = () => {
    const pending = selected;
    setSelected(null);
    setAuth({ ready: true, enabled: true, user: null });
    setAuthModal({ mode: 'login', pending });
  };
  const goBooking = () => document.getElementById('booking')?.scrollIntoView({ behavior: 'smooth' });

  return (
    <>
      <AccountBar
        user={auth.user}
        shop={shop}
        cartCount={cart.cart.count}
        onCart={() => setCartOpen(true)}
        onAccount={() => setAccountOpen(true)}
        onLogin={() => setAuthModal({ mode: 'login', pending: null })}
        onSignup={() => setAuthModal({ mode: 'signup', pending: null })}
        onLogout={logout}
      />
      <header className="hero" id="top">
        <Logo />
        <h1>Everyday Assistance, Inside and Outside Your Home.</h1>
        <p className="hero-sub">
          Your trusted companion for everyday needs. Simple, convenient and reliable assistance whenever you need it.
        </p>
        <ActionBar onChatbot={() => setChatOpen(true)} />
        {auth.enabled && !auth.user && (
          <p className="hero-perk">
            Create a free account once. Every order after that is pre-filled.{' '}
            <button type="button" className="link-btn" onClick={() => setAuthModal({ mode: 'signup', pending: null })}>Sign up</button>
          </p>
        )}
      </header>

      <main className="managers">
        {error && (
          <div className="notice" role="alert">
            <p>{error}</p>
            <button className="btn btn-ghost" onClick={load}>Try again</button>
          </div>
        )}
        {!catalog && !error && <p className="loading">Loading services…</p>}
        {catalog && shop && (
          <SubscriptionSection plans={plans} subs={subs} user={auth.user} onChoose={choosePlan} />
        )}
        {catalog &&
          catalog.managers.map((m) => (
            <ManagerSection
              key={m.id}
              manager={m}
              services={catalog.services.filter((s) => s.manager === m.id)}
              onSelect={onSelectService}
              shop={shop}
              onAdd={addService}
              busyId={cart.busyId}
              qtyOf={cart.qtyOf}
            />
          ))}
        <BookingForm user={auth.user} />
      </main>

      <Footer />

      {selected && !shop && (
        <BookingModal
          service={selected}
          user={auth.user}
          onLoginRequired={sessionEnded}
          convenienceFee={catalog.convenienceFee}
          paymentMode={catalog.paymentMode}
          onClose={() => setSelected(null)}
        />
      )}

      {resetToken && (
        <ResetPasswordModal
          token={resetToken}
          onClose={() => setResetToken('')}
          onAskAgain={() => { setResetToken(''); setAuthModal({ mode: 'forgot', pending: null }); }}
          onDone={(user) => { setResetToken(''); setAuth({ ready: true, enabled: true, user }); toasts.push('Your password was changed. You are logged in.', 'success'); }}
        />
      )}

      {authModal && (
        <AuthModal
          initialMode={authModal.mode}
          service={authModal.pending}
          message={authModal.message}
          onSuccess={onAuthed}
          onClose={() => setAuthModal(null)}
        />
      )}

      {shop && cartOpen && (
        <CartDrawer
          cart={cart.cart}
          busyId={cart.busyId}
          loading={cart.loading}
          pendingSubs={auth.user ? pendingSubs : []}
          onClose={() => setCartOpen(false)}
          onQty={changeQty}
          onRemove={removeLine}
          onCheckout={startCheckout}
          onPaySub={(s) => payExisting({ paymentId: s.paymentId, amount: s.price, reference: `${s.label} subscription`, title: `${s.label} subscription`, lines: [['Plan', `${s.label} subscription`], ['Duration', `${s.durationDays} days from verification`]] })}
        />
      )}

      {shop && checkout && auth.user && (
        <CheckoutModal
          kind={checkout.kind}
          user={auth.user}
          cart={cart.cart}
          plan={checkout.plan}
          existing={checkout.existing}
          onClose={() => { setCheckout(null); cart.refresh(); loadSubs(); }}
          onChanged={() => { cart.refresh(); loadSubs(); }}
          onAuthLost={authLost}
          onOpenAccount={() => setAccountOpen(true)}
        />
      )}

      {shop && accountOpen && auth.user && (
        <AccountPanel user={auth.user} subs={subs} onClose={() => setAccountOpen(false)} onPay={payExisting} onAuthLost={authLost} />
      )}

      {shop && auth.user && <PaymentConfirmed user={auth.user} onViewAccount={() => setAccountOpen(true)} />}
      <Toasts list={toasts.list} dismiss={toasts.dismiss} />

      <Chatbot
        open={chatOpen}
        onOpen={() => setChatOpen(true)}
        onClose={closeChat}
        catalog={catalog}
        onOpenService={openService}
        onBook={goBooking}
      />
    </>
  );
}
