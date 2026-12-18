import { useRef, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import { confirmPhoneCode, firebaseEnabled, friendlyFirebaseError, sendPhoneCode } from '../lib/firebase';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { getMyProfile } from '../lib/api';
import { formatMobile, friendlyAuthError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { useAsync } from '../lib/useAsync';
import { useCooldown } from '../lib/useCooldown';
import { ErrorNote, Loading, SuccessNote, Field } from '../components/ui';

/**
 * After creating an account with email or Google: confirm the mobile number by
 * SMS, which adds it to the login so "Mobile number" sign-in works for it.
 * Optional: "Skip for now" keeps email / Google sign-in only.
 */
export default function VerifyMobile() {
  const { loading, session } = useSession();
  const navigate = useNavigate();
  const profile = useAsync(getMyProfile, [session?.user.id]);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const confirmation = useRef<ConfirmationResult | null>(null);
  const [resendIn, startCooldown] = useCooldown();

  if (loading || profile.loading) return <Loading />;
  if (!session) return <Navigate to="/signin" replace />;

  const verified = session.user.phone ? normalizeMobile(session.user.phone) : null;
  const phone = profile.data?.phone ?? null;

  if (verified)
    return (
      <section className="narrow" aria-labelledby="verify-title">
        <h1 id="verify-title">Mobile number verified</h1>
        <div className="card auth-card">
          <SuccessNote>You can sign in with {formatMobile(verified)} and an SMS code.</SuccessNote>
          <p>
            <Link className="btn btn-primary" to="/">Go to Find Stock</Link>
          </p>
        </div>
      </section>
    );

  if (!phone)
    return (
      <section className="narrow">
        <h1>Verify your mobile number</h1>
        <p>Finish creating your account first.</p>
        <Link className="btn btn-primary" to="/setup">Create account</Link>
      </section>
    );

  async function sendCode() {
    setError(null);
    setBusy(true);
    // Show the code box straight away; the SMS arrives while you wait.
    setSent(true);
    setCode('');
    setInfo(`Sending code to ${formatMobile(phone!)}…`);
    confirmation.current = null;
    try {
      if (firebaseEnabled) {
        confirmation.current = await sendPhoneCode(phone!, 'recaptcha-slot');
      } else {
        // Supabase sends a code to the new number; it is added to the login once the code is entered.
        const { error } = await db().auth.updateUser({ phone: phone! });
        if (error) throw error;
      }
      setInfo(`Code sent to ${formatMobile(phone!)}. Enter the 6-digit code below.`);
      startCooldown(30);
    } catch (err) {
      setInfo(null);
      setError(firebaseEnabled ? friendlyFirebaseError(err) : friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const token = code.replace(/\s/g, '');
    if (!/^\d{4,10}$/.test(token)) return setError('Enter the code from the SMS.');
    setError(null);
    setBusy(true);
    try {
      if (firebaseEnabled) {
        if (!confirmation.current) throw new Error('The code has not been sent yet. Tap "Send a new code".');
        await confirmPhoneCode(confirmation.current, token, 'link-phone');
        await db().auth.refreshSession();
      } else {
        const { error } = await db().auth.verifyOtp({ phone: phone!, token, type: 'phone_change' });
        if (error) throw error;
      }
      navigate('/', { replace: true });
    } catch (err) {
      setInfo(null);
      setError(firebaseEnabled ? friendlyFirebaseError(err) : friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="narrow" aria-labelledby="verify-title">
      <h1 id="verify-title">Verify your mobile number</h1>
      <div className="card auth-card">
        <p>
          Your account is ready. Confirm <strong>{formatMobile(phone)}</strong> with one SMS code so you can also sign in with
          your mobile number.
        </p>
        <ErrorNote>{error}</ErrorNote>
        <SuccessNote>{info}</SuccessNote>
        {!sent ? (
          <div className="actions">
            <button type="button" className="btn btn-primary" onClick={() => void sendCode()} disabled={busy}>
              {busy ? 'Sending code…' : 'Send code'}
            </button>
            <Link className="btn btn-ghost" to="/">Skip for now</Link>
          </div>
        ) : (
          <form className="auth-form" onSubmit={verify} noValidate>
            <Field label={`6-digit code sent to ${formatMobile(phone)}`} htmlFor="verify-code">
              <input id="verify-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <div className="actions">
              <button type="button" className="link" onClick={() => void sendCode()} disabled={busy || resendIn > 0}>
                {resendIn > 0 ? `Send a new code (${resendIn}s)` : 'Send a new code'}
              </button>
              <Link to="/">Skip for now</Link>
              <button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6}>
                {busy ? 'Please wait…' : 'Verify'}
              </button>
            </div>
          </form>
        )}
        <div id="recaptcha-slot" />
      </div>
    </section>
  );
}
