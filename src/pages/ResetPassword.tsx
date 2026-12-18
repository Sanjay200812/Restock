import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { formatMobile, friendlyAuthError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { MIN_PASSWORD } from '../components/AccountForm';
import { ErrorNote, Field, Loading } from '../components/ui';
import { PasswordInput } from '../components/PasswordInput';

/**
 * Choose a new password. Reached from the "choose a new password" email link, or
 * after confirming an SMS code on Reset your password. Either one signs you in first.
 */
export default function ResetPassword() {
  const { loading, session, shop } = useSession();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <Loading />;
  if (!session)
    return (
      <section className="narrow">
        <h1>Choose a new password</h1>
        <ErrorNote>This link has expired or was already used.</ErrorNote>
        <p>
          Go to <Link to="/forgot-password">Reset your password</Link> to get a new link or an SMS code.
        </p>
      </section>
    );

  const phone = session.user.phone ? normalizeMobile(session.user.phone) : null;
  const who = session.user.email || (phone ? formatMobile(phone) : '');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) return setError(`Choose a password of at least ${MIN_PASSWORD} characters.`);
    if (password !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      const { error } = await db().auth.updateUser({ password });
      if (error) throw error;
      navigate(shop ? '/' : '/setup', { replace: true });
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="narrow" aria-labelledby="reset-title">
      <h1 id="reset-title">Choose a new password</h1>
      <form className="card auth-form" onSubmit={submit} noValidate>
        {who && <p className="muted small">For {who}</p>}
        <Field label="New password" htmlFor="new-password" hint={`At least ${MIN_PASSWORD} characters.`}>
          <PasswordInput id="new-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Type it again" htmlFor="confirm-password">
          <PasswordInput id="confirm-password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save new password'}
          </button>
        </div>
      </form>
    </section>
  );
}
