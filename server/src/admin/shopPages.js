/* ===== Shop: cart, subscriptions, UPI checkout, account. Uses the colours and fonts from index.css. ===== */

/* ---------- top bar additions ---------- */
.nav-link { text-decoration: none; }
.account-name-btn { display: inline-flex; align-items: center; gap: 6px; text-decoration: none; color: var(--brown); }
.show-xs { display: none; }
@media (max-width: 520px) { .hide-xs { display: none; } .show-xs { display: inline; } .topbar-actions { gap: 12px; } }
.cart-btn {
  position: relative; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%;
  border: 1.5px solid var(--line); background: var(--white); color: var(--brown); cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, transform 0.15s ease;
}
.cart-btn:hover { border-color: var(--orange); background: var(--peach-soft); }
.cart-btn:active { transform: scale(0.95); }
.cart-badge {
  position: absolute; top: -5px; right: -5px; min-width: 21px; height: 21px; padding: 0 5px; border-radius: 999px;
  background: var(--orange); color: #fff; font-size: 0.72rem; font-weight: 700; display: grid; place-items: center;
  border: 2px solid var(--cream); animation: pop 0.3s cubic-bezier(0.2, 1.4, 0.4, 1);
}

/* ---------- service cards (shop mode) ---------- */
.service-card.shop-card { padding: 0; overflow: hidden; cursor: default; gap: 0; width: 100%; }
.service-card.shop-card:hover { transform: translateY(-3px); }
.svc-img { display: block; width: 100%; aspect-ratio: 8 / 5; object-fit: cover; background: #ffffff; }
.svc-img-icon { aspect-ratio: auto; height: 132px; display: grid; place-items: center; color: var(--orange-dark); background: #ffffff; }
.svc-body { padding: 18px 20px 6px; flex: 1; width: 100%; }
.svc-body h3 { margin-top: 0; }
.svc-body p { margin-top: 6px; }
.svc-foot { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px 20px; flex-wrap: wrap; }
.svc-price { display: grid; gap: 2px; }
.svc-price strong { font-family: var(--font-display); font-size: 1.45rem; line-height: 1.1; letter-spacing: -0.01em; }
.in-cart { display: inline-flex; align-items: center; gap: 4px; font-size: 0.78rem; font-weight: 600; color: var(--ok); }
.service-card .add-btn { margin-top: 0; min-height: 44px; }

/* ---------- subscription plans ---------- */
.manager.plans { background: linear-gradient(160deg, #fff7ec 0%, var(--peach-soft) 100%); }
.plan-grid { display: grid; gap: 16px; grid-template-columns: 1fr; }
@media (min-width: 640px) { .plan-grid { grid-template-columns: 1fr 1fr; } }
.plan-card {
  position: relative; display: flex; flex-direction: column; gap: 6px; background: var(--white); border: 1.5px solid var(--line);
  border-radius: var(--r-md); padding: 24px; box-shadow: 0 2px 8px -4px rgba(92, 52, 20, 0.18);
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
}
.plan-card:hover:not(.is-off) { transform: translateY(-3px); box-shadow: var(--shadow); border-color: #e2b890; }
.plan-card.plan-monthly { border-color: #e6c3a0; }
.plan-card.is-active { border-color: var(--ok); box-shadow: 0 0 0 3px rgba(47, 122, 75, 0.12); }
.plan-card.is-off { opacity: 0.8; }
.plan-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.plan-tag { display: inline-flex; align-items: center; gap: 4px; padding: 3px 11px; border-radius: 999px; background: #e1f3e8; color: var(--ok); font-size: 0.8rem; font-weight: 600; }
.plan-tag.wait { background: #fff4d6; color: #6b4e08; }
.plan-card h3 { font-family: var(--font-display); font-size: 1.5rem; font-weight: 600; letter-spacing: -0.01em; }
.plan-price { display: flex; align-items: baseline; gap: 4px; margin-top: 2px; }
.plan-price strong { font-family: var(--font-display); font-size: 2.3rem; line-height: 1; letter-spacing: -0.02em; }
.plan-price span { color: var(--brown-soft); font-size: 1rem; }
.plan-price .plan-na { font-size: 1.15rem; color: var(--brown-soft); font-family: var(--font-body); font-weight: 600; letter-spacing: 0; }
.plan-meta { color: var(--brown-soft); font-size: 0.92rem; margin-bottom: 10px; flex: 1; }
.plan-card .btn-block { margin-top: 4px; }
.active-sub {
  display: flex; align-items: center; gap: 14px; background: #e1f3e8; border: 1px solid #b9dfc8; color: #1d5a37;
  border-radius: var(--r-md); padding: 14px 18px; margin-bottom: 16px;
}
.active-sub svg { flex-shrink: 0; }
.active-sub div { display: grid; gap: 1px; }
.active-sub span { font-size: 0.9rem; opacity: 0.9; }

/* ---------- cart drawer ---------- */
.drawer-overlay { align-items: stretch; justify-content: flex-end; padding: 0; }
.drawer {
  display: flex; flex-direction: column; width: min(440px, 100%); height: 100dvh; background: var(--white); outline: none;
  box-shadow: -20px 0 60px -20px rgba(58, 36, 23, 0.45); animation: slide 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
}
@keyframes slide { from { transform: translateX(40px); opacity: 0; } }
.drawer-head { display: flex; align-items: center; justify-content: space-between; padding: 18px 20px; border-bottom: 1px solid var(--line); }
.drawer-head h2 { font-family: var(--font-display); font-size: 1.4rem; font-weight: 600; display: flex; align-items: center; gap: 10px; }
.count-pill { background: var(--orange); color: #fff; font-family: var(--font-body); font-size: 0.8rem; font-weight: 700; border-radius: 999px; padding: 1px 10px; }
.icon-btn { display: grid; place-items: center; width: 40px; height: 40px; border: 0; border-radius: 50%; background: transparent; cursor: pointer; color: var(--brown); }
.icon-btn:hover:not(:disabled) { background: var(--cream); }
.icon-btn.danger:hover:not(:disabled) { background: #fdecea; color: var(--danger); }
.icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.drawer-body { flex: 1; overflow-y: auto; padding: 12px 20px; }
.drawer-empty { display: grid; justify-items: center; gap: 10px; text-align: center; color: var(--brown-soft); padding: 56px 0; }
.drawer-empty svg { color: #cdb59d; }
.cart-list { list-style: none; margin: 0; padding: 0; }
.cart-line { display: grid; grid-template-columns: 64px 1fr auto; gap: 14px; padding: 16px 0; border-bottom: 1px solid var(--line); align-items: start; }
.cart-line:last-child { border-bottom: 0; }
.cart-thumb { width: 64px; height: 64px; border-radius: 14px; object-fit: cover; background: var(--peach); }
.cart-thumb-icon { display: grid; place-items: center; color: var(--orange-dark); }
.cart-info { display: grid; gap: 2px; min-width: 0; }
.cart-info > strong { line-height: 1.3; overflow-wrap: anywhere; }
.cart-info > span { color: var(--brown-soft); font-size: 0.88rem; }
.cart-end { display: grid; justify-items: end; gap: 4px; }
.qty { display: inline-flex; align-items: center; gap: 2px; margin-top: 8px; border: 1.5px solid var(--line); border-radius: 999px; width: fit-content; background: var(--white); }
.qty button { width: 36px; height: 36px; display: grid; place-items: center; border: 0; background: transparent; border-radius: 50%; cursor: pointer; color: var(--brown); }
.qty button:hover:not(:disabled) { background: var(--peach-soft); color: var(--orange-dark); }
.qty button:disabled { opacity: 0.4; cursor: not-allowed; }
.qty output { min-width: 28px; text-align: center; font-weight: 700; }
.drawer-foot { padding: 16px 20px calc(18px + env(safe-area-inset-bottom)); border-top: 1px solid var(--line); background: var(--cream); }
.drawer-foot .btn-block { margin-top: 12px; }
.cart-sub { display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: center; background: #fff4d6; border: 1px solid #f0d78a; border-radius: var(--r-md); padding: 12px 14px; margin: 8px 0; }
.cart-sub-icon { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 12px; background: #fff; color: var(--orange-dark); }
.cart-sub div { display: grid; gap: 1px; min-width: 0; }
.cart-sub span { font-size: 0.82rem; color: #6b4e08; }
.btn-sm { padding: 7px 16px; font-size: 0.86rem; }

/* ---------- toasts ---------- */
.toasts { position: fixed; z-index: 80; left: 50%; bottom: calc(20px + env(safe-area-inset-bottom)); transform: translateX(-50%); display: grid; gap: 8px; width: min(440px, calc(100vw - 24px)); pointer-events: none; }
.toast {
  pointer-events: auto; display: flex; align-items: center; gap: 10px; background: var(--brown); color: #fff; border-radius: 14px;
  padding: 12px 12px 12px 14px; box-shadow: 0 14px 40px -12px rgba(58, 36, 23, 0.6); animation: rise 0.25s cubic-bezier(0.2, 0.8, 0.2, 1); font-size: 0.93rem;
}
.toast.error { background: #8f2615; }
.toast-icon { display: grid; place-items: center; flex-shrink: 0; width: 24px; height: 24px; border-radius: 50%; background: rgba(255, 255, 255, 0.18); }
.toast-text { flex: 1; min-width: 0; }
.toast-action { background: none; border: 0; color: #ffd2ae; font-weight: 700; cursor: pointer; padding: 6px 4px; text-decoration: underline; text-underline-offset: 3px; white-space: nowrap; }
.toast-x { display: grid; place-items: center; background: none; border: 0; color: #fff; opacity: 0.7; cursor: pointer; width: 28px; height: 28px; border-radius: 50%; }
.toast-x:hover { opacity: 1; background: rgba(255, 255, 255, 0.14); }

/* ---------- checkout and UPI QR ---------- */
.checkout-modal h2.step-title { margin-right: 44px; }
.opt { font-weight: 400; color: var(--brown-soft); }
.center-state { display: grid; justify-items: center; gap: 14px; text-align: center; padding: 30px 0; }
.spinner.dark { border-color: rgba(194, 96, 26, 0.25); border-top-color: var(--orange); width: 30px; height: 30px; }
.qr-card { display: grid; justify-items: center; gap: 12px; text-align: center; background: #fffdfa; border: 1.5px solid var(--line); border-radius: var(--r-md); padding: 20px 16px; margin-bottom: 18px; }
.qr-img { display: block; width: min(280px, 100%); height: auto; aspect-ratio: 1; object-fit: contain; background: #fff; padding: 10px; border-radius: 16px; border: 1px solid var(--line); }
.qr-caption { color: var(--brown-soft); font-size: 0.9rem; }
.qr-missing { display: grid; gap: 10px; justify-items: center; color: var(--danger); }
.qr-missing p:last-of-type { color: var(--brown-soft); }
.payee { display: grid; grid-template-columns: auto 1fr; gap: 4px 14px; margin: 0; text-align: left; font-size: 0.93rem; }
.payee dt { color: var(--brown-soft); }
.payee dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.payee .link-btn { display: inline-flex; align-items: center; gap: 4px; margin-left: 6px; font-size: 0.84rem; }
.upi-open { width: 100%; max-width: 280px; }
@media (min-width: 900px) and (hover: hover) { .upi-open { display: none; } } /* "open my UPI app" only makes sense on a phone */
.pay-steps { margin: 0 0 16px; padding-left: 22px; display: grid; gap: 6px; color: var(--brown); font-size: 0.95rem; }
.hint { color: var(--brown-soft); font-size: 0.82rem; }
.pay-note { display: flex; gap: 8px; align-items: flex-start; font-size: 0.86rem; color: var(--brown-soft); margin-top: 12px; }
.pay-note svg { flex-shrink: 0; margin-top: 3px; }
.result-mark.wait { background: #d9a21b; }
.status.wait { background: #fff4d6; color: #6b4e08; }

/* ---------- my account ---------- */
.account-modal { max-width: 680px; }
.acc-sub { color: var(--brown-soft); margin: -6px 0 6px; overflow-wrap: anywhere; }
.acc-h { font-size: 0.82rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--brown-soft); margin: 22px 0 10px; font-weight: 600; }
.acc-empty { color: var(--brown-soft); padding: 8px 0; }
.acc-row { display: flex; justify-content: space-between; gap: 14px; align-items: flex-start; padding: 14px 16px; border: 1px solid var(--line); border-radius: var(--r-md); margin-bottom: 10px; background: #fffdfa; }
.acc-row > div:first-child { display: grid; gap: 2px; min-width: 0; }
.acc-row span { color: var(--brown-soft); font-size: 0.88rem; }
.acc-items { overflow-wrap: anywhere; }
.acc-warn { color: var(--danger) !important; }
.acc-badges { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; align-items: center; }
@media (max-width: 520px) { .acc-row { flex-direction: column; } .acc-badges { justify-content: flex-start; } }

/* On very small screens the cart line stacks so the stepper is easy to tap. */
@media (max-width: 380px) { .cart-line { grid-template-columns: 52px 1fr; } .cart-thumb { width: 52px; height: 52px; } .cart-end { grid-column: 2; grid-auto-flow: column; justify-content: space-between; align-items: center; } }

/* While the cart is open, pop-ups appear at the top so they never cover the Checkout button. */
body:has(.drawer) .toasts { bottom: auto; top: 14px; }

/* Payment confirmed: success pop-up and the green "Payment successful" lines in My account */
.paid-line { display: inline-flex; align-items: center; gap: 6px; color: #1f6b3c; font-weight: 600; font-size: 0.9rem; }
.active-sub .paid-line { color: inherit; }
.confirmed-modal { max-width: 440px; text-align: center; }
.confirmed-icon { color: #1f8a4c; display: flex; justify-content: center; margin: 4px 0 6px; animation: confirmPop 0.45s cubic-bezier(0.2, 1.4, 0.4, 1); }
.confirmed-title { margin: 0; color: #1f6b3c; }
.confirmed-sub { margin: 6px 0 16px; opacity: 0.8; }
.confirmed-list { list-style: none; margin: 0 0 18px; padding: 0; display: grid; gap: 8px; text-align: left; max-height: 220px; overflow: auto; }
.confirmed-list li { display: flex; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: 12px; background: #e9f6ee; }
.confirmed-list li div { display: grid; gap: 2px; }
.confirmed-list li span { font-size: 0.85rem; opacity: 0.8; }
@keyframes confirmPop { from { transform: scale(0.4); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .confirmed-icon { animation: none; } }

/* Service cards: plain white all over */
.service-card.shop-card { background: #ffffff; }
.svc-img-icon { height: 96px; }

/* Collapsible manager section (Inside House Manager) */
.manager-toggle { display: flex; width: 100%; align-items: center; justify-content: space-between; gap: 16px; padding: 0; margin: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; border-radius: 12px; }
.manager-toggle:focus-visible { outline: 3px solid var(--orange-dark, #9a4710); outline-offset: 6px; }
.manager-toggle h2 { margin: 0; }
.manager-chevron { flex: none; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: #fff; color: var(--orange-dark, #9a4710); box-shadow: 0 1px 4px rgba(80, 40, 10, 0.15); transition: transform 0.25s ease; }
.manager-toggle[aria-expanded="true"] .manager-chevron { transform: rotate(180deg); }
.manager.is-closed .manager-head { margin-bottom: 0; }
.service-grid[hidden] { display: none; }
@media (prefers-reduced-motion: reduce) { .manager-chevron { transition: none; } }

/* Forgot password link under the password field */
.forgot-link { justify-self: end; margin-top: 6px; font-size: 0.9rem; }
