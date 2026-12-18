import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { friendlyAuthError } from '../lib/format';
import { useSession } from '../lib/session';
import { ErrorNote, Field, Loading, SuccessNote } from '../components/ui';

const MIN_PASSWORD = 8;

/**
 * Sign in or sign up with Google, or with email and password. Either way, a new
 * account then fills in a short form about the person and their shop (SetupShop).
 */
export default function SignIn({ mode }: { mode: 'signin' | 'signup' }) {
  const { loading, session, shop } = useSession();
  const signup = mode === 'signup';
  const [busy, setBusy] = useState<'google' | 'email' | 'reset' | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  // Supabase puts an error in the address bar if a Google sign-in or an email link failed.
  const [error, setError] = useState<string | null>(() => {
    const p = new URLSearchParams(window.location.search);
    const msg = p.get('error_description') || p.get('error');
    return msg ? `Sign-in did not finish: ${msg}` : null;
  });

  if (loading) return <Loading />;
  if (session) return <Navigate to={shop ? '/' : '/setup'} replace />;

  // After Google or an email link, come back here; this page then sends you on.
  const backHere = `${window.location.origin}/${signup ? 'signup' : 'signin'}`;

  async function continueWithGoogle() {
    setBusy('google');
    setError(null);
    setInfo(null);
    try {
      const { error } = await db().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: backHere, queryParams: { prompt: 'select_account' } },
      });
      if (error) throw error;
      // The browser is now on its way to Google.
    } catch (err) {
      setError(friendlyAuthError(err));
      setBusy(null);
    }
  }

  async function withEmail(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const addr = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(addr)) return setError('Enter a valid email address.');
    if (signup && password.length < MIN_PASSWORD) return setError(`Choose a password of at least ${MIN_PASSWORD} characters.`);
    if (!password) return setError('Enter your password.');
    setBusy('email');
    try {
      if (signup) {
        const { data, error } = await db().auth.signUp({
          email: addr,
          password,
          options: { emailRedirectTo: `${window.location.origin}/signin` },
        });
        if (error) throw error;
        if (!data.session) {
          // Email confirmation is on: Supabase sent a link.
          setInfo(`We sent a confirmation link to ${addr}. Open it on this device to finish signing up.`);
          setPassword('');
        }
        // With a session, the redirect above sends the new account to "Finish signing up".
      } else {
        const { error } = await db().auth.signInWithPassword({ email: addr, password });
        if (error) throw error;
      }
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  async function forgotPassword() {
    setError(null);
    setInfo(null);
    const addr = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(addr)) return setError('Type your email address above first, then tap "Forgot password?".');
    setBusy('reset');
    try {
      const { error } = await db().auth.resetPasswordForEmail(addr, { redirectTo: `${window.location.origin}/reset-password` });
      if (error) throw error;
      setInfo(`If an account uses ${addr}, we sent it a link to choose a new password.`);
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="narrow" aria-labelledby="signin-title">
      <h1 id="signin-title">{signup ? 'Create your StockLoop account' : 'Sign in to StockLoop'}</h1>
      <div className="card auth-card">
        {signup && (
          <>
            <p>It takes two steps:</p>
            <ol className="steps-list">
              <li>Continue with Google, or create a login with your email and a password.</li>
              <li>Tell us your name, mobile number and your shop's details: name, type of business, area and pickup address.</li>
            </ol>
          </>
        )}
        <ErrorNote>{error}</ErrorNote>
        <SuccessNote>{info}</SuccessNote>

        <button type="button" className="btn btn-google" onClick={() => void continueWithGoogle()} disabled={busy !== null}>
          <GoogleMark />
          {busy === 'google' ? 'Opening Google…' : 'Continue with Google'}
        </button>

        <p className="divider" role="separator">
          <span>or use your email</span>
        </p>

        <form className="auth-form" onSubmit={withEmail} noValidate>
          <Field label="Email" htmlFor="auth-email">
            <input id="auth-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password" htmlFor="auth-password" hint={signup ? `At least ${MIN_PASSWORD} characters.` : undefined}>
            <input
              id="auth-password"
              type="password"
              autoComplete={signup ? 'new-password' : 'current-password'}
              required
              minLength={signup ? MIN_PASSWORD : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <div className="actions">
            {!signup && (
              <button type="button" className="link" onClick={() => void forgotPassword()} disabled={busy !== null}>
                {busy === 'reset' ? 'Sending…' : 'Forgot password?'}
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy !== null}>
              {busy === 'email' ? 'Please wait…' : signup ? 'Sign up with email' : 'Sign in with email'}
            </button>
          </div>
        </form>
      </div>
      <p>
        {signup ? (
          <>
            Already have an account? <Link to="/signin">Sign in</Link>
          </>
        ) : (
          <>
            New to StockLoop? <Link to="/signup">Sign up</Link>
          </>
        )}
      </p>
    </section>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.5 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
      <path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C1 16.5 0 20.1 0 24s1 7.5 2.6 10.8l7.8-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.4 0-11.7-4-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}
