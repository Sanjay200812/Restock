import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addAnotherAccount, forgetAccount, savedAccounts, switchToAccount } from '../lib/accounts';
import { useSession } from '../lib/session';
import { useToast } from './Toast';

const initial = (name: string | null) => (name || '?').trim().charAt(0).toUpperCase() || '?';

/**
 * The other accounts signed in on this browser, and "Add another account".
 * Shown in the account menu (desktop) and the side menu (phone).
 */
export function AccountSwitcher({ onDone, itemRole }: { onDone?: () => void; itemRole?: 'menuitem' }) {
  const { session, shop } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const others = savedAccounts().filter((a) => a.userId !== session?.user.id);

  async function open(userId: string) {
    setBusy(userId);
    const ok = await switchToAccount(userId, shop?.name);
    setBusy(null);
    if (ok) {
      onDone?.();
      // Reload so every page shows the other shop's data.
      window.location.assign('/');
    } else {
      toast({ kind: 'error', text: 'That account was signed out. Please sign in to it again.', link: { to: '/signin', label: 'Sign in' } });
    }
  }

  return (
    <div className="acct-switch">
      {others.length > 0 && <p className="acct-switch-title muted small">Switch account</p>}
      {others.map((a) => (
        <div key={a.userId} className="acct-switch-row">
          <button type="button" role={itemRole} className="acct-switch-btn" disabled={busy !== null} onClick={() => void open(a.userId)}>
            <span className="avatar avatar-small" aria-hidden="true">{initial(a.shopName ?? a.email)}</span>
            <span className="acct-switch-text">
              <strong>{a.shopName ?? 'StockLoop account'}</strong>
              {a.email && <span className="muted small">{a.email}</span>}
            </span>
            {busy === a.userId && <span className="muted small">Opening…</span>}
          </button>
          <button
            type="button"
            className="acct-switch-forget"
            aria-label={`Remove ${a.shopName ?? a.email ?? 'account'} from this browser`}
            title="Remove from this browser"
            onClick={() => {
              forgetAccount(a.userId);
              setBusy(null);
              toast({ kind: 'ok', text: 'Removed from this browser.' });
              onDone?.();
            }}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        role={itemRole}
        className="acct-switch-add"
        disabled={busy !== null}
        onClick={async () => {
          await addAnotherAccount(shop?.name);
          onDone?.();
          navigate('/signin', { state: { notice: 'Sign in to the other account. Your first account stays signed in; switch any time from the account menu.' } });
        }}
      >
        <span className="avatar avatar-small avatar-add" aria-hidden="true">+</span> Add another account
      </button>
    </div>
  );
}
