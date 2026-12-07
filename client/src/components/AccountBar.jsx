import { User, ShoppingCart } from 'lucide-react';

// Sticky top bar: logo on the left; on the right the cart (with its item count), Plans link, and Log in / Sign up
// (or the person's name, "My account" and Log out).
export default function AccountBar({ user, onLogin, onSignup, onLogout, shop = false, cartCount = 0, onCart, onAccount }) {
  return (
    <div className="topbar">
      <div className="topbar-inner">
        <a className="topbar-brand" href="#top" aria-label="Helppora home">
          <img src="/logo.png" alt="Helppora" width="70" height="36" onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.nextElementSibling.style.display = 'inline'; }} />
          <span style={{ display: 'none' }}>Helppora</span>
        </a>
        <div className="topbar-actions">
          {shop && <a className="link-btn nav-link" href="#plans">Plans</a>}
          {user ? (
            <>
              {shop
                ? <button type="button" className="link-btn account-name-btn" onClick={onAccount}><User size={16} aria-hidden="true" /> <span className="hide-xs">Hi, {user.name.split(' ')[0]}</span><span className="show-xs">Account</span></button>
                : <span className="account-name"><User size={16} aria-hidden="true" /> Hi, {user.name.split(' ')[0]}</span>}
              <button type="button" className="link-btn" onClick={onLogout}>Log out</button>
            </>
          ) : (
            <>
              <button type="button" className="link-btn" onClick={onLogin}>Log in</button>
              <button type="button" className="btn btn-primary account-signup" onClick={onSignup}>Sign up</button>
            </>
          )}
          {shop && (
            <button type="button" className="cart-btn" onClick={onCart} aria-label={`Open cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`}>
              <ShoppingCart size={20} aria-hidden="true" />
              {cartCount > 0 && <span className="cart-badge" aria-hidden="true">{cartCount > 99 ? '99+' : cartCount}</span>}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
