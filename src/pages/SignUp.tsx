import { t } from '../lib/i18n';
import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { db } from '../lib/supabase';
import { accountStatus } from '../lib/api';
import { friendlyAuthError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { AccountForm, type AccountValues } from '../components/AccountForm';
import { GoogleButton } from '../components/GoogleButton';
import { Loading, SuccessNote } from '../components/ui';

/** The business details are kept on the login until the email is confirmed; /setup then saves them. */
export type PendingSignup = Omit<AccountValues, 'password' | 'email'>;

/**
 * Create account (signed out). One form: name, mobile, email, password, business
 * name, type, area and full address. Supabase makes the login (email + password)
 * and sends a confirmation link; the business details ride along on the login and
 * are saved the first time you sign in.
 */
export default function SignUp() {
  const { loading, session, shop } = useSession();
  const state = (useLocation().state ?? {}) as { email?: string; phone?: string; notice?: string };
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (loading) return <Loading />;
  if (session) return <Navigate to={shop ? '/' : '/setup'} replace />;

  async function create(v: AccountValues) {
    setError(null);
    const email = v.email.trim().toLowerCase();
    const phone = normalizeMobile(v.phone)!;
    try {
      // If the email or the mobile already has an account, sign in instead of making a second one.
      const [byEmail, byPhone] = await Promise.all([accountStatus({ email }), accountStatus({ phone })]);
      if (byEmail && byEmail !== 'none' && byEmail !== 'invalid') {
        return setError('An account with this email already exists. Sign in instead.');
      }
      if (byPhone && byPhone !== 'none' && byPhone !== 'invalid') {
        return setError('An account with this mobile number already exists. Sign in instead.');
      }
      const pending: PendingSignup = {
        fullName: v.fullName.trim(),
        phone,
        shopName: v.shopName.trim(),
        businessType: v.businessType,
        areaId: v.areaId,
        pickupAddress: v.pickupAddress.trim(),
        shopPhone: v.shopPhone.trim(),
        gstin: v.gstin.trim(),
        acceptTerms: v.acceptTerms,
      };
      const { data, error } = await db().auth.signUp({
        email,
        password: v.password,
        options: {
          emailRedirectTo: `${window.location.origin}/signin`,
          data: { full_name: pending.fullName, pending_signup: pending },
        },
      });
      if (error) throw error;
      // Supabase hides whether an email is taken: a taken one comes back with no identities.
      if (data.user && data.user.identities?.length === 0) {
        return setError('An account with this email already exists. Sign in instead.');
      }
      // With a session (email confirmation off), this page now moves on to /setup, which saves the business.
      if (!data.session) setSentTo(email);
    } catch (err) {
      setError(friendlyAuthError(err));
    }
  }

  if (sentTo)
    return (
      <section className="narrow" aria-labelledby="signup-title">
        <h1 id="signup-title">{t('Check your email')}</h1>
        <div className="card auth-card">
          <SuccessNote>{t('We sent a confirmation link to')}{' '}{sentTo}.</SuccessNote>
          <p>{t('Open it on this device. Your account and business are ready the moment you sign in.')}</p>
          <p>
            <Link className="btn btn-primary" to="/signin">{t('Go to Sign in')}</Link>
          </p>
        </div>
      </section>
    );

  return (
    <section className="narrow" aria-labelledby="signup-title">
      <h1 id="signup-title">{t('Create your StockLoop account')}</h1>
      <SuccessNote>{state.notice}</SuccessNote>
      <div className="card auth-card">
        <p>{t('Have a Google account? Start with it and we\'ll fill in your name and email:')}</p>
        <GoogleButton onError={setError} />
      </div>
      <p className="divider" role="separator">
        <span>{t('or fill in your details')}</span>
      </p>
      <AccountForm
        initial={{ email: state.email ?? '', phone: state.phone ?? '' }}
        askPassword
        submitLabel="Create account"
        busyLabel="Creating account…"
        error={error}
        onSubmit={create}
      />
      <p>
        {t('Already have an account?')}{' '}<Link to="/signin">{t('Sign in')}</Link>
      </p>
    </section>
  );
}
