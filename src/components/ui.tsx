import { t } from '../lib/i18n';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { statusIcons, statusLabels } from '../lib/format';
import type { DealStatus } from '../lib/types';

export function StatusBadge({ status }: { status: DealStatus }) {
  return (
    <span className={`badge badge-${status}`}>
      <span aria-hidden="true">{statusIcons[status]}</span> {t(statusLabels[status])}
    </span>
  );
}

/** Shows the three-step path with the current step marked in text, not just colour. */
export function StatusSteps({ status }: { status: DealStatus }) {
  if (status === 'cancelled') return null;
  const steps: DealStatus[] = ['pending', 'held', 'picked_up'];
  const current = steps.indexOf(status);
  return (
    <ol className="steps" aria-label={t('Deal progress')}>
      {steps.map((s, i) => (
        <li key={s} className={i < current ? 'done' : i === current ? 'current' : 'todo'} aria-current={i === current ? 'step' : undefined}>
          <span aria-hidden="true">{i < current ? '✔' : i === current ? '●' : '○'}</span> {t(statusLabels[s])}
        </li>
      ))}
    </ol>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p className="note note-error" role="alert">
      <span aria-hidden="true">⚠ </span>
      {(typeof children === 'string' ? t(children) : children)}
    </p>
  );
}

export function SuccessNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p className="note note-success" role="status">
      <span aria-hidden="true">✔ </span>
      {(typeof children === 'string' ? t(children) : children)}
    </p>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{t(title)}</p>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <p className="loading" role="status">
      {t(label)}
    </p>
  );
}

/** Accessible modal built on <dialog>: focus is trapped and Esc closes it. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Focus returns to the button that opened the popup when it closes. The button is
  // noted on the first render, before the popup moves the focus inside itself.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    return () => {
      setTimeout(() => {
        // Only once the popup is really gone (React may re-run effects while it stays open).
        if (ref.current?.isConnected) return;
        if (opener && document.contains(opener)) opener.focus();
      }, 0);
    };
  }, [opener]);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      d.showModal();
      // A field marked data-autofocus gets the focus once the popup is open (it
      // cannot take focus before, while the popup is still closed).
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    // Tab and Shift+Tab stay inside the popup.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !d) return;
      const items = [...d.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !d.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !d.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    d?.addEventListener('cancel', onCancel);
    d?.addEventListener('keydown', onKey);
    return () => {
      d?.removeEventListener('cancel', onCancel);
      d?.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <dialog ref={ref} className="modal" aria-labelledby={titleId}>
      <div className="modal-head">
        <h2 id={titleId}>{t(title)}</h2>
        <button type="button" className="btn btn-ghost" onClick={onClose} aria-label={t('Close')}>
          ✕
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  htmlFor: string;
}) {
  return (
    <div className={`field${error ? ' field-invalid' : ''}`}>
      <label htmlFor={htmlFor}>{t(label)}</label>
      {children}
      {hint && <p className="hint">{(typeof hint === 'string' ? t(hint) : hint)}</p>}
      {error && (
        <p className="field-error" id={`${htmlFor}-error`}>
          <span aria-hidden="true">⚠ </span>
          {t(error)}
        </p>
      )}
    </div>
  );
}
