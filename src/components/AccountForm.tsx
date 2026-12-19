import { t } from '../lib/i18n';
import { useState, type ReactNode } from 'react';
import { getAreas } from '../lib/api';
import { formatMobile, gstinError, normalizeMobile } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { BUSINESS_TYPES } from '../lib/types';
import { ErrorNote, Field, Loading } from './ui';
import { PasswordInput } from './PasswordInput';

export const MIN_PASSWORD = 8;

export interface AccountValues {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  shopName: string;
  businessType: string;
  areaId: string;
  pickupAddress: string;
  shopPhone: string;
  gstin: string;
  acceptTerms: boolean;
}

type Key = keyof AccountValues | 'confirm';
type Errors = Partial<Record<Key, string>>;

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * The "Create account" form, used both when signed out (all fields) and after
 * Google sign-in (email comes from Google, so it is shown, not asked for).
 * Required: name, mobile, email, business name, area, type of business, full
 * address and a password. Shop phone and GSTIN are optional.
 */
export function AccountForm({
  initial,
  lockedEmail,
  lockedPhone,
  askPassword,
  submitLabel,
  busyLabel,
  error,
  onSubmit,
  extraActions,
}: {
  initial?: Partial<AccountValues>;
  lockedEmail?: string;
  lockedPhone?: string;
  askPassword: boolean;
  submitLabel: string;
  busyLabel: string;
  error?: string | null;
  onSubmit: (v: AccountValues) => Promise<void>;
  extraActions?: ReactNode;
}) {
  const areas = useAsync(getAreas, []);
  const [v, setV] = useState<AccountValues>({
    fullName: '', phone: '', email: '', password: '', shopName: '', businessType: '', areaId: '',
    pickupAddress: '', shopPhone: '', gstin: '', acceptTerms: false,
    ...initial,
  });
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const set = <K extends keyof AccountValues>(k: K, val: AccountValues[K]) => setV((o) => ({ ...o, [k]: val }));

  function check(): Errors {
    const e: Errors = {};
    if (v.fullName.trim().length < 2) e.fullName = 'Enter your full name.';
    if (!lockedPhone && !normalizeMobile(v.phone)) e.phone = 'Enter a 10-digit mobile number, like 98480 12345.';
    if (!lockedEmail && !EMAIL_RE.test(v.email.trim())) e.email = 'Enter your email address, like name@example.com.';
    if (askPassword) {
      if (v.password.length < MIN_PASSWORD) e.password = t('Choose a password of at least {n} characters.', { n: MIN_PASSWORD });
      else if (confirm !== v.password) e.confirm = 'The two passwords do not match.';
    }
    if (v.shopName.trim().length < 2) e.shopName = 'Enter your business name.';
    if (!v.businessType) e.businessType = 'Choose the type of business.';
    if (!v.areaId) e.areaId = 'Choose your area.';
    const addr = v.pickupAddress.trim().length;
    if (addr < 10 || addr > 200) e.pickupAddress = 'Enter the full address (10 to 200 characters).';
    if (v.shopPhone.trim() && !normalizeMobile(v.shopPhone)) e.shopPhone = 'Enter a 10-digit number, or leave it empty to use your mobile.';
    const g = gstinError(v.gstin);
    if (g) e.gstin = g;
    if (!v.acceptTerms) e.acceptTerms = 'Please confirm to continue.';
    return e;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    const e = check();
    setErrors(e);
    if (Object.keys(e).length) {
      setFormError('Please fix the highlighted fields.');
      document.getElementById(`su-${Object.keys(e)[0]}`)?.focus();
      return;
    }
    setFormError(null);
    setBusy(true);
    try {
      await onSubmit({ ...v, email: lockedEmail || v.email.trim(), phone: lockedPhone || v.phone });
    } finally {
      setBusy(false);
    }
  }

  const described = (k: Key) => (errors[k] ? { 'aria-invalid': true, 'aria-describedby': `su-${k}-error` } : {});

  if (areas.loading) return <Loading />;

  return (
    <form className="card signup-form" onSubmit={submit} noValidate>
      <fieldset>
        <legend>{t('About you')}</legend>
        <Field label={t('Full name')} htmlFor="su-fullName" error={errors.fullName}>
          <input id="su-fullName" autoComplete="name" maxLength={80} value={v.fullName} onChange={(e) => set('fullName', e.target.value)} {...described('fullName')} />
        </Field>
        {lockedPhone ? (
          <Field label={t('Mobile number')} htmlFor="su-phone" hint={t('Checked by SMS when you signed in.')}>
            <input id="su-phone" type="tel" value={formatMobile(lockedPhone)} readOnly />
          </Field>
        ) : (
          <Field label={t('Mobile number')} htmlFor="su-phone" hint={t('You can sign in with it. Only shops you have an open deal with can see it.')} error={errors.phone}>
            <input id="su-phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98480 12345" value={v.phone} onChange={(e) => set('phone', e.target.value)} {...described('phone')} />
          </Field>
        )}
        {lockedEmail ? (
          <Field label={t('Email')} htmlFor="su-email" hint={t('From your sign-in.')}>
            <input id="su-email" type="email" value={lockedEmail} readOnly />
          </Field>
        ) : (
          <Field label={t('Email')} htmlFor="su-email" hint={t('You sign in with it. Not shown to other shops.')} error={errors.email}>
            <input id="su-email" type="email" autoComplete="email" placeholder={t('name@example.com')} value={v.email} onChange={(e) => set('email', e.target.value)} {...described('email')} />
          </Field>
        )}
        {askPassword && (
          <>
            <Field label={t('Password')} htmlFor="su-password" hint={`At least ${MIN_PASSWORD} characters.`} error={errors.password}>
              <PasswordInput id="su-password" autoComplete="new-password" value={v.password} onChange={(e) => set('password', e.target.value)} {...described('password')} />
            </Field>
            <Field label={t('Type the password again')} htmlFor="su-confirm" error={errors.confirm}>
              <PasswordInput id="su-confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} {...described('confirm')} />
            </Field>
          </>
        )}
      </fieldset>

      <fieldset>
        <legend>{t('Your business')}</legend>
        <Field label={t('Business name')} htmlFor="su-shopName" hint={t('Other shops see this on your listings and orders.')} error={errors.shopName}>
          <input id="su-shopName" autoComplete="organization" maxLength={80} value={v.shopName} onChange={(e) => set('shopName', e.target.value)} {...described('shopName')} />
        </Field>
        <Field label={t('Type of business')} htmlFor="su-businessType" error={errors.businessType}>
          <select id="su-businessType" value={v.businessType} onChange={(e) => set('businessType', e.target.value)} {...described('businessType')}>
            <option value="">{t('Choose…')}</option>
            {BUSINESS_TYPES.map((b) => (
              <option key={b.value} value={b.value}>{t(b.label)}</option>
            ))}
          </select>
        </Field>
        <Field label={t('Area')} htmlFor="su-areaId" hint={t('Buyers find you by area.')} error={errors.areaId}>
          <select id="su-areaId" value={v.areaId} onChange={(e) => set('areaId', e.target.value)} {...described('areaId')}>
            <option value="">{t('Choose…')}</option>
            {areas.data?.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </Field>
        <Field label={t('Full address')} htmlFor="su-pickupAddress" hint={t('Door number, street, landmark, town and PIN code. Shown only to shops with an open deal, for pickup.')} error={errors.pickupAddress}>
          <textarea id="su-pickupAddress" rows={3} maxLength={200} autoComplete="street-address" value={v.pickupAddress} onChange={(e) => set('pickupAddress', e.target.value)} {...described('pickupAddress')} />
        </Field>
        <details className="optional-details">
          <summary>{t('More business details (optional)')}</summary>
          <Field label={t('Shop phone for pickups')} htmlFor="su-shopPhone" hint={t('Leave empty to use your mobile number.')} error={errors.shopPhone}>
            <input id="su-shopPhone" type="tel" inputMode="tel" value={v.shopPhone} onChange={(e) => set('shopPhone', e.target.value)} {...described('shopPhone')} />
          </Field>
          <Field label={t('GSTIN')} htmlFor="su-gstin" error={errors.gstin}>
            <input id="su-gstin" maxLength={20} autoCapitalize="characters" value={v.gstin} onChange={(e) => set('gstin', e.target.value)} {...described('gstin')} />
          </Field>
        </details>
      </fieldset>

      <div className="check-row">
        <input id="su-acceptTerms" type="checkbox" checked={v.acceptTerms} onChange={(e) => set('acceptTerms', e.target.checked)} {...described('acceptTerms')} />
        <label htmlFor="su-acceptTerms">
          {t('I run or work at this business, the details above are true, and I will pay or hand over stock at pickup as agreed.')}</label>
      </div>
      {errors.acceptTerms && <p className="field-error" id="su-acceptTerms-error">{errors.acceptTerms}</p>}

      <ErrorNote>{formError || error || areas.error}</ErrorNote>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? busyLabel : submitLabel}
        </button>
        {extraActions}
      </div>
    </form>
  );
}
