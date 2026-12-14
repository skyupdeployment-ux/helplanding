import ServiceCard from './ServiceCard.jsx';
import { HIDDEN_MANAGER_IDS } from '../config.js';

export default function ManagerSection({ manager, services, onSelect, shop, onAdd, busyId, qtyOf }) {
  if (HIDDEN_MANAGER_IDS.includes(manager.id)) return null; // hidden in config.js
  return (
    <section className={`manager manager-${manager.id}`} aria-labelledby={`${manager.id}-title`}>
      <div className="manager-head">
        <h2 id={`${manager.id}-title`}>
          <span aria-hidden="true">{manager.emoji}</span> {manager.title}
        </h2>
        <p>{manager.tagline}</p>
      </div>
      <div className="service-grid">
        {services.map((s) => (
          <ServiceCard key={s.id} service={s} onSelect={onSelect} shop={shop} onAdd={onAdd} busy={busyId === s.id} inCart={qtyOf ? qtyOf(s.id) : 0} />
        ))}
      </div>
    </section>
  );
}
