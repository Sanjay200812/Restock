import { useRef, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import { confirmPhoneCode, firebaseEnabled, friendlyFirebaseError, sendPhoneCode } from '../lib/firebase';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { accountStatus } from '../lib/api';
import { formatMobile, friendlyAuthError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { EMAIL_RE } from '../components/AccountForm';
import { GoogleButton } from '../components/GoogleButton';
import { ErrorNote, Field, Loading, SuccessNote } from '../components/ui';
import { PasswordInput } from '../components/PasswordInput';
import { useCooldown } from '../lib/useCooldown';

type Tab = 'email' | 'mobile';

/**
 * Sign in. Two tabs side by side:
 *   Sign in        → email + password. If the password is refused, we check whether the
 *                    email has an account at all; if not, you go to Create account.
 *   Mobile number  → mobile + SMS code, only for numbers that already have an account.
 *                    An unknown number goes to Create account; no SMS is sent and no
 *                    login is made.
 * Continue with Google sits below both. After Google, /setup asks to create an account
 * if that Google account doesn't have a StockLoop shop yet.
 */
export default function SignIn() {
  const { loading, session, shop } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState<Tab>('email');
  const [busy, setBusy] = useState<'email' | 'sms' | 'verify' | 'resend' | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mobile, setMobile] = useState('');
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  const confirmation = useRef<ConfirmationResult | null>(null);
  const [resendIn, startCooldown] = useCooldown();
  const [info, setInfo] = useState<string | null>((location.state as { notice?: string } | null)?.notice ?? null);
  // Supabase puts an error in the address bar if a Google sign-in or an email link failed.
  const [error, setError] = useState<string | null>(() => {
    const p = new URLSearchParams(window.location.search);
    const msg = p.get('error_description') || p.get('error');
    return msg ? `Sign-in did not finish: ${msg}` : null;
  });

  if (loading) return <Loading />;
  // Signed in: go in if there is a shop, otherwise /setup asks to create the account.
  if (session) return <Navigate to={shop ? '/' : '/setup'} replace />;

  function reset(next?: Tab) {
    setError(null);
    setInfo(null);
    setUnconfirmed(null);
    if (next) setTab(next);
  }

  async function signInWithEmail(e: React.FormEvent) {
    e.preventDefault();
    reset();
    const addr = email.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) return setError('Enter a valid email address.');
    if (!password) return setError('Enter your password.');
    setBusy('email');
    try {
      const { error } = await db().auth.signInWithPassword({ email: addr, password });
      if (!error) return; // Signed in: this page now sends you on.
      if (/Email not confirmed/i.test(error.message)) {
        setUnconfirmed(addr);
        return setError('Please confirm your email first: open the link we sent you.');
      }
      if (!/Invalid login credentials/i.test(error.message)) throw error;
      // The password was refused. Is there an account with this email at all?
      switch (await accountStatus({ email: addr })) {
        case 'none':
          return navigate('/signup', { state: { email: addr, notice: `No account uses ${addr} yet. Create your account below.` } });
        case 'password':
          return setError('Wrong password. Try again, or tap "Forgot password?".');
        case 'google':
          return setError('This email signs in with Google. Tap "Continue with Google" below, or use "Forgot password?" to set a password.');
        case 'mobile':
          return setError('This email belongs to an account that signs in with its mobile number. Use the "Mobile number" tab.');
        default:
          throw error;
      }
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  async function resendConfirmation() {
    if (!unconfirmed) return;
    setBusy('resend');
    try {
      const { error } = await db().auth.resend({ type: 'signup', email: unconfirmed, options: { emailRedirectTo: `${window.location.origin}/signin` } });
      if (error) throw error;
      setError(null);
      setInfo(`We sent a new confirmation link to ${unconfirmed}.`);
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    reset();
    const phone = normalizeMobile(mobile);
    if (!phone) return setError('Enter a 10-digit mobile number, like 98480 12345.');
    setBusy('sms');
    try {
      // Check first, so an unknown number never gets an SMS or a new login.
      const status = await accountStatus({ phone });
      if (status === 'none') {
        return navigate('/signup', { state: { phone, notice: `No account uses ${formatMobile(phone)} yet. Create your account below.` } });
      }
      if (!firebaseEnabled && status === 'unverified') {
        return setError('This number is on an account but is not verified for SMS sign-in yet. Sign in with your email and password, then verify your number.');
      }
      // Go straight to the code box; the SMS is sent from there.
      setCodeSentTo(phone);
      setCode('');
    } catch (err) {
      setError(friendlyAuthError(err));
      return;
    } finally {
      setBusy(null);
    }
    await deliverCode(phone);
  }

  /** Sends (or re-sends) the SMS code to a number that has an account. */
  async function deliverCode(phone: string) {
    setError(null);
    setInfo(`Sending code to ${formatMobile(phone)}…`);
    setBusy('sms');
    confirmation.current = null;
    try {
      if (firebaseEnabled) {
        // Firebase sends the SMS; the code proves the number, so it also works for numbers not yet verified.
        confirmation.current = await sendPhoneCode(phone, 'recaptcha-slot');
      } else {
        // Never create a login here.
        const { error } = await db().auth.signInWithOtp({ phone, options: { shouldCreateUser: false } });
        if (error) throw error;
      }
      setInfo(`Code sent to ${formatMobile(phone)}. Enter the 6-digit code below.`);
      startCooldown(30);
    } catch (err) {
      setInfo(null);
      setError(firebaseEnabled ? friendlyFirebaseError(err) : friendlyAuthError(err));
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
      if (firebaseEnabled) {
        if (!confirmation.current) throw new Error('The code has not been sent yet. Tap "Send a new code".');
        const result = await confirmPhoneCode(confirmation.current, token);
        if (result.status === 'new') {
          return navigate('/signup', { state: { phone: codeSentTo, notice: `${formatMobile(codeSentTo)} is verified. Create your account below.` } });
        }
        return; // Signed in: this page now sends you on.
      }
      const { error } = await db().auth.verifyOtp({ phone: codeSentTo, token, type: 'sms' });
      if (error) throw error;
      // Signed in: this page now sends you on.
    } catch (err) {
      setInfo(null);
      setError(firebaseEnabled ? friendlyFirebaseError(err) : friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="narrow" aria-labelledby="signin-title">
      <h1 id="signin-title">Sign in to StockLoop</h1>
      <div className="card auth-card">
        <div className="method-switch" role="tablist" aria-label="How to sign in">
          <button type="button" role="tab" id="tab-email" aria-controls="panel-email" aria-selected={tab === 'email'} className={tab === 'email' ? 'on' : ''} onClick={() => reset('email')}>
            Sign in
          </button>
          <button type="button" role="tab" id="tab-mobile" aria-controls="panel-mobile" aria-selected={tab === 'mobile'} className={tab === 'mobile' ? 'on' : ''} onClick={() => reset('mobile')}>
            Mobile number
          </button>
        </div>

        <ErrorNote>{error}</ErrorNote>
        <SuccessNote>{info}</SuccessNote>
        {unconfirmed && (
          <p>
            <button type="button" className="link" onClick={() => void resendConfirmation()} disabled={busy !== null}>
              {busy === 'resend' ? 'Sending…' : 'Send the confirmation link again'}
            </button>
          </p>
        )}

        {tab === 'email' ? (
          <form id="panel-email" role="tabpanel" aria-labelledby="tab-email" className="auth-form" onSubmit={signInWithEmail} noValidate>
            <Field label="Email" htmlFor="auth-email">
              <input id="auth-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password" htmlFor="auth-password">
              <PasswordInput id="auth-password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <div className="actions">
              <Link to="/forgot-password" state={{ email: email.trim() }}>Forgot password?</Link>
              <button type="submit" className="btn btn-primary" disabled={busy !== null}>
                {busy === 'email' ? 'Signing in…' : 'Sign in'}
              </button>
            </div>
          </form>
        ) : !codeSentTo ? (
          <form id="panel-mobile" role="tabpanel" aria-labelledby="tab-mobile" className="auth-form" onSubmit={sendCode} noValidate>
            <Field label="Mobile number" htmlFor="auth-mobile" hint="The number on your StockLoop account. We'll send a one-time code by SMS; standard SMS rates may apply.">
              <input id="auth-mobile" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98480 12345" value={mobile} onChange={(e) => setMobile(e.target.value)} />
            </Field>
            <div className="actions">
              <span />
              <button type="submit" className="btn btn-primary" disabled={busy !== null}>
                {busy === 'sms' ? 'Sending code…' : 'Send code'}
              </button>
            </div>
          </form>
        ) : (
          <form id="panel-mobile" role="tabpanel" aria-labelledby="tab-mobile" className="auth-form" onSubmit={verifyCode} noValidate>
            <Field label={`6-digit code sent to ${formatMobile(codeSentTo)}`} htmlFor="auth-code">
              <input id="auth-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <div className="actions">
              <button type="button" className="link" onClick={() => { setCodeSentTo(null); setInfo(null); setError(null); }} disabled={busy === 'verify'}>
                Change number
              </button>
              <button type="button" className="link" onClick={() => void deliverCode(codeSentTo)} disabled={busy !== null || resendIn > 0}>
                {busy === 'sms' ? 'Sending…' : resendIn > 0 ? `Send a new code (${resendIn}s)` : 'Send a new code'}
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy !== null || code.length !== 6}>
                {busy === 'verify' ? 'Checking…' : busy === 'sms' ? 'Sending code…' : 'Verify and sign in'}
              </button>
            </div>
          </form>
        )}

        <p className="divider" role="separator">
          <span>or</span>
        </p>
        <GoogleButton onError={(m) => { setInfo(null); setError(m); }} disabled={busy !== null} />
        <div id="recaptcha-slot" />
      </div>
      <p>
        New to StockLoop? <Link to="/signup">Create account</Link>
      </p>
    </section>
  );
}
