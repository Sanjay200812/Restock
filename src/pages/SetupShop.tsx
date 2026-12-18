import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { completeSignup, getAreas } from '../lib/api';
import { formatMobile, friendlyError, gstinError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { useAsync } from '../lib/useAsync';
import { BUSINESS_TYPES } from '../lib/types';
import { ErrorNote, Field, Loading } from '../components/ui';

type Errors = Partial<Record<'fullName' | 'phone' | 'email' | 'shopName' | 'businessType' | 'areaId' | 'pickupAddress' | 'shopPhone' | 'gstin' | 'acceptTerms', string>>;

/** Step 2 of signing up: after Google, the person tells us about themselves and their shop. */
export default function SetupShop() {
  const { loading, session, shop, refreshShop, signOut } = useSession();
  const navigate = useNavigate();
  const areas = useAsync(getAreas, []);
  const meta = (session?.user.user_metadata ?? {}) as { full_name?: string; name?: string };

  const [fullName, setFullName] = useState(meta.full_name || meta.name || '');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [shopName, setShopName] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [areaId, setAreaId] = useState('');
  const [pickupAddress, setPickupAddress] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <Loading />;
  if (!session) return <Navigate to="/signup" replace />;
  if (shop) return <Navigate to="/" replace />;

  // Whatever the person signed in with is already verified, so it is shown, not asked for.
  const authEmail = session.user.email || '';
  const authPhone = session.user.phone ? normalizeMobile(session.user.phone) : null;
  const signedInWith = authPhone && !authEmail ? `mobile number ${formatMobile(authPhone)}` : authEmail;

  function check(): Errors {
    const e: Errors = {};
    if (fullName.trim().length < 2) e.fullName = 'Enter your full name.';
    if (!authPhone && !normalizeMobile(phone)) e.phone = 'Enter a 10-digit mobile number, like 98480 12345.';
    if (!authEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) e.email = 'Enter your email address, like name@example.com.';
    if (shopName.trim().length < 2) e.shopName = 'Enter your shop name.';
    if (!businessType) e.businessType = 'Choose the type of business.';
    if (!areaId) e.areaId = 'Choose your area.';
    const addr = pickupAddress.trim().length;
    if (addr < 10 || addr > 200) e.pickupAddress = 'Enter the pickup address (10 to 200 characters).';
    if (shopPhone.trim() && !normalizeMobile(shopPhone)) e.shopPhone = 'Enter a 10-digit number, or leave it empty to use your mobile.';
    const g = gstinError(gstin);
    if (g) e.gstin = g;
    if (!acceptTerms) e.acceptTerms = 'Please confirm to continue.';
    return e;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const e = check();
    setErrors(e);
    if (Object.keys(e).length) {
      setError('Please fix the highlighted fields.');
      document.getElementById(`su-${Object.keys(e)[0]}`)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await completeSignup({
        fullName: fullName.trim(),
        phone: authPhone ?? phone,
        email: authEmail || email.trim(),
        shopName: shopName.trim(),
        businessType,
        areaId,
        pickupAddress: pickupAddress.trim(),
        shopPhone: shopPhone.trim(),
        gstin,
        acceptTerms,
      });
      await refreshShop();
      navigate('/');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  const err = (k: keyof Errors) => errors[k];
  const described = (k: keyof Errors) => (errors[k] ? { 'aria-invalid': true, 'aria-describedby': `su-${k}-error` } : {});

  return (
    <section className="narrow" aria-labelledby="setup-title">
      <h1 id="setup-title">Finish signing up</h1>
      <p className="lead">
        Signed in with <strong>{signedInWith}</strong>. Tell us about you and your shop. Your login belongs to one shop.
      </p>
      {areas.loading ? (
        <Loading />
      ) : (
        <form className="card signup-form" onSubmit={submit} noValidate>
          <fieldset>
            <legend>About you</legend>
            <Field label="Full name" htmlFor="su-fullName" error={err('fullName')}>
              <input id="su-fullName" autoComplete="name" maxLength={80} value={fullName} onChange={(e) => setFullName(e.target.value)} {...described('fullName')} />
            </Field>
            {authPhone ? (
              <Field label="Mobile number" htmlFor="su-phone" hint="Checked by SMS when you signed in.">
                <input id="su-phone" type="tel" value={formatMobile(authPhone)} readOnly />
              </Field>
            ) : (
              <Field label="Mobile number" htmlFor="su-phone" hint="Only shops you have an open deal with can see it." error={err('phone')}>
                <input id="su-phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98480 12345" value={phone} onChange={(e) => setPhone(e.target.value)} {...described('phone')} />
              </Field>
            )}
            {authEmail ? (
              <Field label="Email" htmlFor="su-email" hint="From your sign-in.">
                <input id="su-email" type="email" value={authEmail} readOnly />
              </Field>
            ) : (
              <Field label="Email" htmlFor="su-email" hint="For account messages. Not shown to other shops." error={err('email')}>
                <input id="su-email" type="email" autoComplete="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} {...described('email')} />
              </Field>
            )}
          </fieldset>

          <fieldset>
            <legend>Your shop</legend>
            <Field label="Shop name" htmlFor="su-shopName" hint="Other shops see this on your listings and orders." error={err('shopName')}>
              <input id="su-shopName" autoComplete="organization" maxLength={80} value={shopName} onChange={(e) => setShopName(e.target.value)} {...described('shopName')} />
            </Field>
            <Field label="Type of business" htmlFor="su-businessType" error={err('businessType')}>
              <select id="su-businessType" value={businessType} onChange={(e) => setBusinessType(e.target.value)} {...described('businessType')}>
                <option value="">Choose…</option>
                {BUSINESS_TYPES.map((b) => (
                  <option key={b.value} value={b.value}>{b.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Area" htmlFor="su-areaId" error={err('areaId')}>
              <select id="su-areaId" value={areaId} onChange={(e) => setAreaId(e.target.value)} {...described('areaId')}>
                <option value="">Choose…</option>
                {areas.data?.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Pickup address" htmlFor="su-pickupAddress" hint="Door number, street and a landmark. Shown only to shops with an open deal." error={err('pickupAddress')}>
              <textarea id="su-pickupAddress" rows={2} maxLength={200} autoComplete="street-address" value={pickupAddress} onChange={(e) => setPickupAddress(e.target.value)} {...described('pickupAddress')} />
            </Field>
            <Field label="Shop phone for pickups (optional)" htmlFor="su-shopPhone" hint="Leave empty to use your mobile number." error={err('shopPhone')}>
              <input id="su-shopPhone" type="tel" inputMode="tel" value={shopPhone} onChange={(e) => setShopPhone(e.target.value)} {...described('shopPhone')} />
            </Field>
            <Field label="GSTIN (optional)" htmlFor="su-gstin" error={err('gstin')}>
              <input id="su-gstin" maxLength={20} autoCapitalize="characters" value={gstin} onChange={(e) => setGstin(e.target.value)} {...described('gstin')} />
            </Field>
          </fieldset>

          <div className="check-row">
            <input id="su-acceptTerms" type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} {...described('acceptTerms')} />
            <label htmlFor="su-acceptTerms">
              I run or work at this shop, the details above are true, and I will pay or hand over stock at pickup as agreed.
            </label>
          </div>
          {err('acceptTerms') && <p className="field-error" id="su-acceptTerms-error">{err('acceptTerms')}</p>}

          <ErrorNote>{error || areas.error}</ErrorNote>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Create my shop account'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void signOut()}>
              Cancel and sign out
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
