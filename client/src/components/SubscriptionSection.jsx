import { CalendarDays, CalendarRange, Check, ShieldCheck } from 'lucide-react';
import { rupees } from '../api';

const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const ICON = { weekly: CalendarDays, monthly: CalendarRange };

// Two selectable plan cards. Choosing one starts a pending subscription and opens the UPI payment;
// it becomes Active only after Helppora verifies the payment.
export default function SubscriptionSection({ plans, subs, user, busyPlan, onChoose }) {
  if (!plans?.length) return null;
  const active = subs?.active;
  const pendingOf = (plan) => subs?.subscriptions?.find((s) => s.plan === plan && s.status === 'Pending');

  return (
    <section className="manager plans" id="plans" aria-labelledby="plans-title">
      <div className="manager-head">
        <h2 id="plans-title"><span aria-hidden="true">⭐</span> Subscriptions</h2>
        <p>Pick a weekly or monthly plan. Pay once with any UPI app; your plan starts as soon as Helppora confirms the payment.</p>
      </div>

      {user && active && (
        <div className="active-sub" role="status">
          <ShieldCheck size={22} aria-hidden="true" />
          <div>
            <strong>Your {active.label} subscription is active</strong>
            <span>Valid until {fmt(active.expiryDate)}</span>
          </div>
        </div>
      )}

      <div className="plan-grid">
        {plans.map((p) => {
          const Icon = ICON[p.plan] || CalendarDays;
          const isActive = active?.plan === p.plan;
          const pending = pendingOf(p.plan);
          const perDay = p.price > 0 ? Math.round(p.price / p.durationDays) : 0;
          const busy = busyPlan === p.plan;
          const label = !p.available ? 'Not available yet' : pending ? `Complete ${p.label} payment` : isActive ? `Renew ${p.label}` : `Choose ${p.label}`;
          return (
            <article key={p.plan} className={`plan-card plan-${p.plan}${isActive ? ' is-active' : ''}${!p.available ? ' is-off' : ''}`}>
              <div className="plan-top">
                <span className="icon-badge" aria-hidden="true"><Icon size={24} strokeWidth={1.8} /></span>
                {isActive && <span className="plan-tag"><Check size={13} strokeWidth={3} aria-hidden="true" /> Active</span>}
                {!isActive && pending && <span className="plan-tag wait">Payment pending</span>}
              </div>
              <h3>{p.label}</h3>
              <p className="plan-price">
                {p.available ? (<><strong>{rupees(p.price)}</strong><span> / {p.plan === 'weekly' ? 'week' : 'month'}</span></>) : <strong className="plan-na">Price coming soon</strong>}
              </p>
              <p className="plan-meta">{p.durationDays} days of access{perDay ? ` · about ${rupees(perDay)} a day` : ''}</p>
              <button type="button" className="btn btn-primary btn-block" onClick={() => onChoose(p)} disabled={!p.available || busy} aria-label={label}>
                {busy ? <><span className="spinner" aria-hidden="true" /> Please wait…</> : label}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
