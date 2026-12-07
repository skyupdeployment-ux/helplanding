import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';

// The cart. Signed in: it lives on the server (survives refreshes and devices). Signed out: it is kept in this browser
// and is added to the saved cart as soon as the person logs in. Prices always come from the server at checkout.
const KEY = 'hp_guest_cart';
const empty = { items: [], count: 0, subtotal: 0, convenienceFee: 0, total: 0 };
const readGuest = () => {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((i) => typeof i?.serviceId === 'string' && Number.isInteger(i.quantity) && i.quantity > 0) : [];
  } catch { return []; }
};
const writeGuest = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode: cart just will not persist */ } };

export function useCart({ user, services, fee, onAuthLost }) {
  const [server, setServer] = useState(empty);
  const [guest, setGuest] = useState(readGuest);
  const [busyId, setBusyId] = useState(null);
  const [loading, setLoading] = useState(false);
  const lost = useRef(onAuthLost);
  lost.current = onAuthLost;

  const run = useCallback(async (id, fn) => {
    setBusyId(id);
    try { const next = await fn(); setServer(next); return next; }
    catch (e) { if (e?.status === 401) lost.current?.(); throw e; }
    finally { setBusyId(null); }
  }, []);

  const refresh = useCallback(async () => {
    if (!user) return;
    try { setServer(await api.getCart()); } catch (e) { if (e?.status === 401) lost.current?.(); }
  }, [user]);

  // On sign-in: merge what a guest put in the cart, otherwise just load the saved cart.
  useEffect(() => {
    if (!user) { setServer(empty); return undefined; }
    let live = true;
    (async () => {
      setLoading(true);
      try {
        const g = readGuest();
        const next = g.length ? await api.mergeCart(g) : await api.getCart();
        if (g.length) { writeGuest([]); setGuest([]); }
        if (live) setServer(next);
      } catch (e) { if (e?.status === 401) lost.current?.(); }
      finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [user?.email]); // eslint-disable-line react-hooks/exhaustive-deps

  const guestCart = useMemo(() => {
    const items = guest.map((g) => {
      const s = services?.find((x) => x.id === g.serviceId);
      return s ? { serviceId: s.id, name: s.name, unitPrice: s.amount, imageUrl: s.imageUrl || '', manager: s.manager, quantity: g.quantity, lineTotal: s.amount * g.quantity } : null;
    }).filter(Boolean);
    const subtotal = items.reduce((n, i) => n + i.lineTotal, 0);
    return { items, count: items.reduce((n, i) => n + i.quantity, 0), subtotal, convenienceFee: items.length ? fee : 0, total: items.length ? subtotal + fee : 0 };
  }, [guest, services, fee]);

  const setGuestList = (fn) => setGuest((g) => { const next = fn(g); writeGuest(next); return next; });
  const cart = user ? server : guestCart;
  const qtyOf = (id) => cart.items.find((i) => i.serviceId === id)?.quantity || 0;

  return {
    cart, busyId, loading, qtyOf, refresh,
    add: (service) => user
      ? run(service.id, () => api.addToCart(service.id))
      : Promise.resolve(setGuestList((g) => (g.some((i) => i.serviceId === service.id) ? g.map((i) => (i.serviceId === service.id ? { ...i, quantity: Math.min(20, i.quantity + 1) } : i)) : [...g, { serviceId: service.id, quantity: 1 }]))),
    setQuantity: (id, quantity) => user
      ? run(id, () => api.setCartQuantity(id, quantity))
      : Promise.resolve(setGuestList((g) => (quantity <= 0 ? g.filter((i) => i.serviceId !== id) : g.map((i) => (i.serviceId === id ? { ...i, quantity: Math.min(20, quantity) } : i))))),
    remove: (id) => user
      ? run(id, () => api.removeFromCart(id))
      : Promise.resolve(setGuestList((g) => g.filter((i) => i.serviceId !== id))),
  };
}
