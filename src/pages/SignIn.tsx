import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { friendlyError } from '../lib/format';
import { useSession } from '../lib/session';
import { ErrorNote, Field, SuccessNote } from '../components/ui';

export default function SignIn() {
  const { session } = useSession();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (session) return <Navigate to="/" replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === 'signin') {
        const { error } = await db().auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        navigate('/');
      } else {
        const { data, error } = await db().auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        if (data.session) navigate('/setup');
        else setInfo('Account created. Check your email to confirm it, then sign in.');
      }
    } catch (err) {
      const msg = friendlyError(err);
      setError(/Invalid login credentials/i.test(msg) ? 'Email or password is wrong.' : msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="narrow" aria-labelledby="signin-title">
      <h1 id="signin-title">{mode === 'signin' ? 'Sign in to your shop' : 'Create a shop account'}</h1>
      <form className="card" onSubmit={submit}>
        <Field label="Email" htmlFor="email">
          <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" htmlFor="password" hint={mode === 'signup' ? 'At least 8 characters.' : undefined}>
          <input
            id="password"
            type="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            required
            minLength={mode === 'signup' ? 8 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <SuccessNote>{info}</SuccessNote>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </div>
      </form>
      <p>
        {mode === 'signin' ? 'New to Restock? ' : 'Already have an account? '}
        <button type="button" className="link" onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}>
          {mode === 'signin' ? 'Create an account' : 'Sign in instead'}
        </button>
      </p>
    </section>
  );
}
