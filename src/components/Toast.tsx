import { t } from '../lib/i18n';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'error';
  link?: { to: string; label: string };
}

const Ctx = createContext<(t: Omit<Toast, 'id'>) => void>(() => {});

/** Short notices that slide in at the bottom ("Added to cart", "Saved") and go away by themselves. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const show = useCallback((t: Omit<Toast, 'id'>) => {
    const id = next.current++;
    setToasts((list) => [...list.slice(-2), { ...t, id }]);
    window.setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), t.kind === 'error' ? 6000 : 3500);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((x) => (
          <div key={x.id} className={`toast toast-${x.kind}`}>
            <span>{t(x.text)}</span>
            {x.link && (
              <Link to={x.link.to} className="toast-link">
                {t(x.link.label)}
              </Link>
            )}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  return useContext(Ctx);
}
