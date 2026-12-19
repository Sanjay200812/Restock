import { t } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { completeSignup } from '../lib/api';
import { formatMobile, friendlyAuthError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { AccountForm, type AccountValues } from '../components/AccountForm';
import { ErrorNote, Loading } from '../components/ui';
import type { PendingSignup } from './SignUp';

/**
 * Signed in, but no StockLoop business yet. Two ways to get here:
 *   1. You created an account with email + password and just confirmed the email:
 *      the details you typed are saved now, with no second form.
 *   2. You used Continue with Google (or a mobile login with no business): the
 *      details form opens straight away, with your email (or mobile) filled in.
 */
export default function SetupShop() {
  const { loading, session, shop, refreshShop, signOut } = useSession();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [autoFailed, setAutoFailed] = useState(false);
  const tried = useRef(false);

  const user = session?.user;
  const meta = (user?.user_metadata ?? {}) as { full_name?: string; name?: string; pending_signup?: PendingSignup | null };
  const pending = meta.pending_signup ?? null;
  const authEmail = user?.email || '';
  const authPhone = user?.phone ? normalizeMobile(user.phone) : null;
  // A Google-only login has no password yet, so the form asks for one.
  const askPassword = !(user?.identities ?? []).some((i) => i.provider === 'email');

  async function finish(v: Omit<AccountValues, 'password'> & { password?: string }) {
    if (askPassword && v.password) {
      const { error } = await db().auth.updateUser({ password: v.password });
      if (error) throw error;
    }
    await completeSignup({
      fullName: v.fullName.trim(),
      phone: authPhone ?? v.phone,
      email: authEmail || v.email.trim(),
      shopName: v.shopName.trim(),
      businessType: v.businessType,
      areaId: v.areaId,
      pickupAddress: v.pickupAddress.trim(),
      shopPhone: v.shopPhone.trim(),
      gstin: v.gstin,
      acceptTerms: v.acceptTerms,
    });
    // The details are saved in the database now; drop the copy on the login.
    if (pending) void db().auth.updateUser({ data: { pending_signup: null } });
    // Offer to verify the mobile number by SMS so it can be used to sign in.
    navigate(authPhone ? '/' : '/verify-mobile', { replace: true });
    await refreshShop();
  }

  // Case 1: details typed on Create account are waiting on the login. Save them once.
  useEffect(() => {
    if (!session || shop || !pending || tried.current) return;
    tried.current = true;
    finish({ ...pending, email: authEmail }).catch((err) => {
      setError(friendlyAuthError(err));
      setAutoFailed(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, shop, pending]);

  if (loading) return <Loading />;
  if (!session) return <Navigate to="/signin" replace />;
  if (shop) return <Navigate to="/" replace />;
  if (pending && !autoFailed) return <Loading label={t('Setting up your account…')} />;

  const who = authEmail || (authPhone ? formatMobile(authPhone) : 'this login');

  async function submit(v: AccountValues) {
    setError(null);
    try {
      await finish(v);
    } catch (err) {
      setError(friendlyAuthError(err));
    }
  }

  return (
    <section className="narrow" aria-labelledby="setup-title">
      <h1 id="setup-title">{pending ? t('Check your details') : t('Finish creating your account')}</h1>
      <p className="lead">
        {t('Signed in as')}{' '}<strong>{who}</strong>{t('. A few details about you and your business, and you\'re in.')}</p>
      {autoFailed && <ErrorNote>{t('We could not save your business yet. Fix the details below and try again.')}</ErrorNote>}
      <AccountForm
        initial={{
          fullName: pending?.fullName || meta.full_name || meta.name || '',
          phone: pending?.phone ?? '',
          shopName: pending?.shopName ?? '',
          businessType: pending?.businessType ?? '',
          areaId: pending?.areaId ?? '',
          pickupAddress: pending?.pickupAddress ?? '',
          shopPhone: pending?.shopPhone ?? '',
          gstin: pending?.gstin ?? '',
          acceptTerms: pending?.acceptTerms ?? false,
        }}
        lockedEmail={authEmail || undefined}
        lockedPhone={authPhone ?? undefined}
        askPassword={askPassword}
        submitLabel="Create account"
        busyLabel="Saving…"
        error={error}
        onSubmit={submit}
        extraActions={
          <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
            {t('Cancel and sign out')}</button>
        }
      />
    </section>
  );
}
