import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { formatMobile, friendlyAuthError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { ErrorNote, Field, Loading, SuccessNote } from '../components/ui';

const MIN_PASSWORD = 8;

/**
 * Sign in or sign up with Google, email + password, or mobile number + SMS code.
 * Every new account then fills in a short form about the person and their shop
 * (SetupShop), which makes sure each account has both an email and a mobile number.
 */
export default function SignIn({ mode }: { mode: 'signin' | 'signup' }) {
  const { loading, session, shop } = useSession();
  const signup = mode === 'signup';
  const [busy, setBusy] = useState<'google' | 'email' | 'reset' | 'sms' | 'verify' | null>(null);
  const [method, setMethod] = useState<'email' | 'mobile'>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mobile, setMobile] = useState('');
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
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
      setInfo(null);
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
      setInfo(null);
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    setInfo(null);
    const phone = normalizeMobile(mobile);
    if (!phone) return setError('Enter a 10-digit mobile number, like 98480 12345.');
    setBusy('sms');
    try {
      // On the sign-in page, don't quietly create a new account for an unknown number.
      const { error } = await db().auth.signInWithOtp({ phone, options: { shouldCreateUser: signup } });
      if (error) throw error;
      setCodeSentTo(phone);
      setCode('');
      setInfo(`We sent a code by SMS to ${formatMobile(phone)}.`);
    } catch (err) {
      setInfo(null);
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!codeSentTo) return;
    const token = code.replace(/\s/g, '');
    if (!/^\d{4,10}$/.test(token)) return setError('Enter the code from the SMS.');
    setBusy('verify');
    try {
      const { error } = await db().auth.verifyOtp({ phone: codeSentTo, token, type: 'sms' });
      if (error) throw error;
      // Signed in: this page now sends you on to Find Stock or to finish signing up.
    } catch (err) {
      setInfo(null);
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
      setInfo(null);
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
              <li>Continue with Google, or sign up with your email and a password, or with your mobile number.</li>
              <li>Tell us your name, mobile number, email and your shop's details: name, type of business, area and pickup address.</li>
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
          <span>or use</span>
        </p>

        <div className="method-switch" role="group" aria-label="Sign-in method">
          <button type="button" aria-pressed={method === 'email'} className={method === 'email' ? 'on' : ''} onClick={() => { setMethod('email'); setError(null); setInfo(null); }}>
            Email
          </button>
          <button type="button" aria-pressed={method === 'mobile'} className={method === 'mobile' ? 'on' : ''} onClick={() => { setMethod('mobile'); setError(null); setInfo(null); }}>
            Mobile number
          </button>
        </div>

        {method === 'email' ? (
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
        ) : !codeSentTo ? (
          <form className="auth-form" onSubmit={sendCode} noValidate>
            <Field label="Mobile number" htmlFor="auth-mobile" hint="Indian mobile number. We'll send a one-time code by SMS.">
              <input id="auth-mobile" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98480 12345" value={mobile} onChange={(e) => setMobile(e.target.value)} />
            </Field>
            <div className="actions">
              <button type="submit" className="btn btn-primary" disabled={busy !== null}>
                {busy === 'sms' ? 'Sending…' : 'Send code'}
              </button>
            </div>
          </form>
        ) : (
          <form className="auth-form" onSubmit={verifyCode} noValidate>
            <Field label="Code from the SMS" htmlFor="auth-code">
              <input id="auth-code" inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
            <div className="actions">
              <button type="button" className="link" onClick={() => { setCodeSentTo(null); setInfo(null); }} disabled={busy !== null}>
                Change number
              </button>
              <button type="button" className="link" onClick={() => void sendCode()} disabled={busy !== null}>
                Send a new code
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy !== null}>
                {busy === 'verify' ? 'Checking…' : signup ? 'Verify and sign up' : 'Verify and sign in'}
              </button>
            </div>
          </form>
        )}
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
