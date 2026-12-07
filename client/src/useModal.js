import { useEffect, useRef } from 'react';

// Shared behaviour for dialogs: Escape closes, the page behind does not scroll, focus moves in and returns afterwards.
export function useModal(onClose, locked = false) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  const lockedRef = useRef(locked);
  closeRef.current = onClose;
  lockedRef.current = locked;
  useEffect(() => {
    const before = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape' && !lockedRef.current) closeRef.current(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      if (before && typeof before.focus === 'function') before.focus();
    };
  }, []);
  return ref;
}
