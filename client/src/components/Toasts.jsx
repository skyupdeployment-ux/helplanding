import { useCallback, useRef, useState } from 'react';
import { Check, AlertCircle, X } from 'lucide-react';

// Small pop-up messages ("Added to cart"). Announced to screen readers; they disappear by themselves.
export function useToasts() {
  const [list, setList] = useState([]);
  const n = useRef(0);
  const dismiss = useCallback((id) => setList((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback((text, type = 'success', action = null) => {
    const id = ++n.current;
    setList((l) => [...l.filter((t) => t.text !== text).slice(-1), { id, text, type, action }]); // the same message is not stacked twice
    setTimeout(() => dismiss(id), type === 'error' ? 6000 : 3600);
  }, [dismiss]);
  return { list, push, dismiss };
}

export default function Toasts({ list, dismiss }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.type}`}>
          <span className="toast-icon" aria-hidden="true">{t.type === 'error' ? <AlertCircle size={18} /> : <Check size={18} strokeWidth={2.6} />}</span>
          <span className="toast-text">{t.text}</span>
          {t.action && <button type="button" className="toast-action" onClick={() => { t.action.onClick(); dismiss(t.id); }}>{t.action.label}</button>}
          <button type="button" className="toast-x" onClick={() => dismiss(t.id)} aria-label="Dismiss"><X size={16} /></button>
        </div>
      ))}
    </div>
  );
}
