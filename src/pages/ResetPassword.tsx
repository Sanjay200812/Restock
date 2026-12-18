import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { friendlyAuthError } from '../lib/format';
import { useSession } from '../lib/session';
import { ErrorNote, Field, Loading } from '../components/ui';

const MIN_PASSWORD = 8;

/** Opened from the "choose a new password" email. The link signs the person in first. */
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
          Go to <Link to="/signin">Sign in</Link>, type your email and tap <strong>Forgot password?</strong> to get a new link.
        </p>
      </section>
    );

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
        <p className="muted small">For {session.user.email}</p>
        <Field label="New password" htmlFor="new-password" hint={`At least ${MIN_PASSWORD} characters.`}>
          <input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Type it again" htmlFor="confirm-password">
          <input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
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
