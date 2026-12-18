import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { friendlyError } from '../lib/format';
import { useSession } from '../lib/session';
import { ErrorNote, Loading } from '../components/ui';

/**
 * Sign in and sign up both use Google. Signing up is the same Google step,
 * followed by a short form about you and your shop (see SetupShop).
 */
export default function SignIn({ mode }: { mode: 'signin' | 'signup' }) {
  const { loading, session, shop } = useSession();
  const [busy, setBusy] = useState(false);
  // Supabase puts an error in the address bar if Google sign-in was cancelled or failed.
  const [error, setError] = useState<string | null>(() => {
    const p = new URLSearchParams(window.location.search);
    const msg = p.get('error_description') || p.get('error');
    return msg ? `Google sign-in did not finish: ${msg}` : null;
  });

  if (loading) return <Loading />;
  if (session) return <Navigate to={shop ? '/' : '/setup'} replace />;

  async function continueWithGoogle() {
    setBusy(true);
    setError(null);
    try {
      const { error } = await db().auth.signInWithOAuth({
        provider: 'google',
        options: {
          // Come back to this page; it then sends you on to Find Stock or to finish signing up.
          redirectTo: `${window.location.origin}/${mode === 'signup' ? 'signup' : 'signin'}`,
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) throw error;
      // The browser is now on its way to Google.
    } catch (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  }

  const signup = mode === 'signup';
  return (
    <section className="narrow" aria-labelledby="signin-title">
      <h1 id="signin-title">{signup ? 'Create your StockLoop account' : 'Sign in to StockLoop'}</h1>
      <div className="card auth-card">
        {signup ? (
          <>
            <p>It takes two steps:</p>
            <ol className="steps-list">
              <li>Continue with your Google account.</li>
              <li>Tell us your name, mobile number and your shop's details: name, type of business, area and pickup address.</li>
            </ol>
          </>
        ) : (
          <p>Use the Google account you signed up with.</p>
        )}
        <ErrorNote>{error}</ErrorNote>
        <button type="button" className="btn btn-google" onClick={() => void continueWithGoogle()} disabled={busy}>
          <GoogleMark />
          {busy ? 'Opening Google…' : 'Continue with Google'}
        </button>
        <p className="muted small">
          We only get your name, email and profile picture from Google. We never see your Google password.
        </p>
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
