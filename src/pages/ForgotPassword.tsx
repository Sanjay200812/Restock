import { useRef, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import { confirmPhoneCode, firebaseEnabled, friendlyFirebaseError, sendPhoneCode } from '../lib/firebase';
import { useCooldown } from '../lib/useCooldown';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { accountStatus } from '../lib/api';
import { formatMobile, friendlyAuthError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { EMAIL_RE, MIN_PASSWORD } from '../components/AccountForm';
import { ErrorNote, Field, SuccessNote } from '../components/ui';
import { PasswordInput } from '../components/PasswordInput';

type Way = 'old' | 'email' | 'mobile';

/**
 * Reset or change your password, three ways:
 *   Old password → type the current password and a new one.
 *   Email        → get a link to choose a new password.
 *   Mobile       → get an SMS code, then choose a new password.
 */
export default function ForgotPassword() {
  const { session } = useSession();
  const navigate = useNavigate();
  const fromSignIn = (useLocation().state ?? {}) as { email?: string };
  const [way, setWay] = useState<Way>('old');
  const [email, setEmail] = useState(fromSignIn.email || session?.user.email || '');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [mobile, setMobile] = useState('');
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const confirmation = useRef<ConfirmationResult | null>(null);
  const [resendIn, startCooldown] = useCooldown();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  function pick(w: Way) {
    setWay(w);
    setError(null);
    setInfo(null);
  }

  async function run(fn: () => Promise<void>) {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  const withOldPassword = (e: React.FormEvent) => {
    e.preventDefault();
    const addr = email.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) return setError('Enter a valid email address.');
    if (!oldPassword) return setError('Enter your old password.');
    if (newPassword.length < MIN_PASSWORD) return setError(`Choose a new password of at least ${MIN_PASSWORD} characters.`);
    if (newPassword !== confirm) return setError('The two new passwords do not match.');
    if (newPassword === oldPassword) return setError('The new password must be different from the old one.');
    void run(async () => {
      // Checking the old password signs you in; then the new one is saved.
      const { error } = await db().auth.signInWithPassword({ email: addr, password: oldPassword });
      if (error) {
        if (/Invalid login credentials/i.test(error.message)) throw new Error('The old password is wrong. Try the email or mobile option instead.');
        throw error;
      }
      const { error: e2 } = await db().auth.updateUser({ password: newPassword });
      if (e2) throw e2;
      navigate('/', { replace: true });
    });
  };

  const withEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const addr = email.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) return setError('Enter a valid email address.');
    void run(async () => {
      const { error } = await db().auth.resetPasswordForEmail(addr, { redirectTo: `${window.location.origin}/reset-password` });
      if (error) throw error;
      setInfo(`If an account uses ${addr}, we sent it a link to choose a new password.`);
    });
  };

  const sendCode = (e?: React.FormEvent) => {
    e?.preventDefault();
    const phone = normalizeMobile(mobile);
    if (!phone) return setError('Enter a 10-digit mobile number, like 98480 12345.');
    let ok = false;
    void run(async () => {
      const status = await accountStatus({ phone });
      if (status === 'none') throw new Error('No account uses this mobile number.');
      if (!firebaseEnabled && status === 'unverified') throw new Error('This number is not verified for SMS yet. Use your old password or the email link.');
      // Open the code box straight away, then send the SMS.
      setCodeSentTo(phone);
      setCode('');
      ok = true;
    }).then(() => {
      if (ok) void deliverCode(phone);
    });
  };

  async function deliverCode(phone: string) {
    setError(null);
    setInfo(`Sending code to ${formatMobile(phone)}…`);
    setBusy(true);
    confirmation.current = null;
    try {
      if (firebaseEnabled) {
        confirmation.current = await sendPhoneCode(phone, 'recaptcha-slot');
      } else {
        const { error } = await db().auth.signInWithOtp({ phone, options: { shouldCreateUser: false } });
        if (error) throw error;
      }
      setInfo(`Code sent to ${formatMobile(phone)}. Enter the 6-digit code below.`);
      startCooldown(30);
    } catch (err) {
      setInfo(null);
      setError(firebaseEnabled ? friendlyFirebaseError(err) : friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  const verifyCode = (e: React.FormEvent) => {
    e.preventDefault();
    const token = code.replace(/\s/g, '');
    if (!codeSentTo) return;
    if (!/^\d{4,10}$/.test(token)) return setError('Enter the code from the SMS.');
    setError(null);
    setBusy(true);
    void (async () => {
      try {
        if (firebaseEnabled) {
          if (!confirmation.current) throw new Error('The code has not been sent yet. Tap "Send a new code".');
          const result = await confirmPhoneCode(confirmation.current, token);
          if (result.status !== 'ok') throw new Error('No account uses this mobile number.');
        } else {
          const { error } = await db().auth.verifyOtp({ phone: codeSentTo, token, type: 'sms' });
          if (error) throw error;
        }
        // Signed in with the code: now choose the new password.
        navigate('/reset-password', { replace: true });
      } catch (err) {
        setInfo(null);
        setError(firebaseEnabled ? friendlyFirebaseError(err) : friendlyAuthError(err));
      } finally {
        setBusy(false);
      }
    })();
  };

  return (
    <section className="narrow" aria-labelledby="forgot-title">
      <h1 id="forgot-title">Reset your password</h1>
      <div className="card auth-card">
        <div className="method-switch method-switch-3" role="tablist" aria-label="How to reset your password">
          {(
            [
              ['old', 'Old password'],
              ['email', 'Email link'],
              ['mobile', 'Mobile code'],
            ] as const
          ).map(([w, label]) => (
            <button key={w} type="button" role="tab" aria-selected={way === w} className={way === w ? 'on' : ''} onClick={() => pick(w)}>
              {label}
            </button>
          ))}
        </div>
        <ErrorNote>{error}</ErrorNote>
        <SuccessNote>{info}</SuccessNote>

        {way === 'old' && (
          <form className="auth-form" onSubmit={withOldPassword} noValidate>
            <p className="muted small">Remember your old password? Change it here.</p>
            <Field label="Email" htmlFor="fp-email">
              <input id="fp-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Old password" htmlFor="fp-old">
              <PasswordInput id="fp-old" autoComplete="current-password" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} />
            </Field>
            <Field label="New password" htmlFor="fp-new" hint={`At least ${MIN_PASSWORD} characters.`}>
              <PasswordInput id="fp-new" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </Field>
            <Field label="Type the new password again" htmlFor="fp-confirm">
              <PasswordInput id="fp-confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
            <div className="actions">
              <span />
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Change password'}
              </button>
            </div>
          </form>
        )}

        {way === 'email' && (
          <form className="auth-form" onSubmit={withEmail} noValidate>
            <p className="muted small">We'll email you a link to choose a new password.</p>
            <Field label="Email" htmlFor="fp-email">
              <input id="fp-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <div className="actions">
              <span />
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'Sending…' : 'Send link'}
              </button>
            </div>
          </form>
        )}

        {way === 'mobile' &&
          (!codeSentTo ? (
            <form className="auth-form" onSubmit={sendCode} noValidate>
              <p className="muted small">We'll send an SMS code to the mobile number on your account.</p>
              <Field label="Mobile number" htmlFor="fp-mobile">
                <input id="fp-mobile" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98480 12345" value={mobile} onChange={(e) => setMobile(e.target.value)} />
              </Field>
              <div className="actions">
                <span />
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? 'Sending code…' : 'Send code'}
                </button>
              </div>
            </form>
          ) : (
            <form className="auth-form" onSubmit={verifyCode} noValidate>
              <Field label={`6-digit code sent to ${formatMobile(codeSentTo)}`} htmlFor="fp-code">
                <input id="fp-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              </Field>
              <div className="actions">
                <button type="button" className="link" onClick={() => { setCodeSentTo(null); setInfo(null); setError(null); }} disabled={busy}>
                  Change number
                </button>
                <button type="button" className="link" onClick={() => void deliverCode(codeSentTo)} disabled={busy || resendIn > 0}>
                  {resendIn > 0 ? `Send a new code (${resendIn}s)` : 'Send a new code'}
                </button>
                <button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6}>
                  {busy ? 'Please wait…' : 'Verify code'}
                </button>
              </div>
            </form>
          ))}
      </div>
      <div id="recaptcha-slot" />
      <p>
        <Link to="/signin">Back to Sign in</Link>
      </p>
    </section>
  );
}
