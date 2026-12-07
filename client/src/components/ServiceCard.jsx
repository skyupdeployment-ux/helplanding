import { useState } from 'react';
import { ShoppingCart, Check } from 'lucide-react';
import { serviceIcons } from '../icons.jsx';
import { rupees } from '../api';

// Shop mode: a product-style card (image, name, price, one "Add to Cart" button; nothing to fill in).
// Without the database (no accounts) the old behaviour stays: the card opens the booking popup.
export default function ServiceCard({ service, onSelect, shop = false, onAdd, busy = false, inCart = 0 }) {
  const Icon = serviceIcons[service.id] || serviceIcons.miscellaneous;
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = shop && service.imageUrl && !imgFailed;

  if (!shop) {
    return (
      <article className="service-card" onClick={() => onSelect(service)}>
        <span className="icon-badge" aria-hidden="true"><Icon size={24} strokeWidth={1.8} /></span>
        <h3>{service.name}</h3>
        <p>{service.short}</p>
        <button type="button" className="btn btn-primary" aria-label={`Select service: ${service.name}`}>Select Service</button>
      </article>
    );
  }
  return (
    <article className="service-card shop-card">
      {showImage ? (
        <img className="svc-img" src={service.imageUrl} alt="" loading="lazy" width="480" height="300" onError={() => setImgFailed(true)} />
      ) : (
        <div className="svc-img svc-img-icon" aria-hidden="true"><Icon size={34} strokeWidth={1.6} /></div>
      )}
      <div className="svc-body">
        <h3>{service.name}</h3>
        <p>{service.short}</p>
      </div>
      <div className="svc-foot">
        <div className="svc-price">
          <strong>{rupees(service.amount)}</strong>
          {inCart > 0 && <span className="in-cart"><Check size={13} strokeWidth={3} aria-hidden="true" /> {inCart} in cart</span>}
        </div>
        <button type="button" className="btn btn-primary add-btn" onClick={() => onAdd(service)} disabled={busy} aria-label={`Add ${service.name} to cart`}>
          {busy ? <span className="spinner" aria-hidden="true" /> : <ShoppingCart size={17} aria-hidden="true" />}
          {busy ? 'Adding…' : 'Add to Cart'}
        </button>
      </div>
    </article>
  );
}
