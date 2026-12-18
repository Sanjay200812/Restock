import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getMyAccount, updateMyAccount, type AccountUpdate } from '../lib/api';
import { useBasket } from '../lib/basket';
import { formatMobile, friendlyError, gstinError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { BUSINESS_TYPES, type Shop } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { ErrorNote, Field, Loading } from '../components/ui';
import { useToast } from '../components/Toast';
import { CartIcon, DealsIcon, HeartIcon, ListIcon, LogoutIcon, MailIcon, ShieldIcon, UserIcon } from '../components/Icons';

/** My account: edit your details, see how you sign in, shortcuts, and sign out. */
export default function Account({ shop }: { shop: Shop }) {
  const { session, signOut, refreshShop } = useSession();
  const { saved, cartCount } = useBasket();
  const toast = useToast();
  const navigate = useNavigate();
  const account = useAsync(() => getMyAccount(shop.id), [shop.id]);
  const [v, setV] = useState<AccountUpdate | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof AccountUpdate, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const a = account.data;
    if (!a) return;
    setV({
      fullName: a.profile?.full_name ?? '',
      shopName: a.shop?.name ?? shop.name,
      businessType: a.shop?.business_type ?? 'other',
      pickupAddress: a.contact?.pickup_address ?? '',
      shopPhone: a.contact?.phone ? a.contact.phone.replace(/^\+91/, '') : '',
      gstin: a.contact?.gstin ?? '',
    });
  }, [account.data, shop.name]);

  const set = (k: keyof AccountUpdate, value: string) => setV((x) => (x ? { ...x, [k]: value } : x));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!v) return;
    const errs: typeof errors = {};
    if (v.fullName.trim().length < 2) errs.fullName = 'Enter your full name.';
    if (v.shopName.trim().length < 2) errs.shopName = 'Enter your business name.';
    if (v.pickupAddress.trim().length < 10) errs.pickupAddress = 'Enter the full shop address (at least 10 characters).';
    if (!normalizeMobile(v.shopPhone)) errs.shopPhone = 'Enter a 10-digit mobile number.';
    const g = gstinError(v.gstin);
    if (g) errs.gstin = g;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    setError(null);
    try {
      await updateMyAccount(v);
      await refreshShop();
      void account.reload();
      toast({ kind: 'ok', text: 'Your details are saved' });
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSaving(false);
    }
  }

  const user = session?.user;
  const email = account.data?.profile?.email ?? user?.email ?? '';
  const phone = account.data?.profile?.phone ?? '';
  const phoneVerified = Boolean(user?.phone && user.phone_confirmed_at);
  const hasPassword = Boolean(user?.identities?.some((i) => i.provider === 'email'));
  const google = Boolean(user?.identities?.some((i) => i.provider === 'google'));
  const name = account.data?.profile?.full_name || shop.name;

  return (
    <section className="page" aria-labelledby="account-title">
      <header className="account-hero rise">
        <span className="avatar xl" aria-hidden="true">
          {name.trim().charAt(0).toUpperCase()}
        </span>
        <div>
          <p className="muted small">Hello,</p>
          <h1 id="account-title">{account.data?.profile?.full_name || 'My account'}</h1>
          <p className="muted">{shop.name}</p>
        </div>
      </header>

      <nav className="quick-links" aria-label="Account shortcuts">
        <Link to="/deals" className="quick">
          <DealsIcon />
          <span>My Deals</span>
        </Link>
        <Link to="/cart" className="quick">
          <CartIcon />
          <span>Cart{cartCount ? ` (${cartCount})` : ''}</span>
        </Link>
        <Link to="/saved" className="quick">
          <HeartIcon />
          <span>Saved{saved.length ? ` (${saved.length})` : ''}</span>
        </Link>
        <Link to="/list" className="quick">
          <ListIcon />
          <span>My listings</span>
        </Link>
      </nav>

      <div className="account-grid">
        <form className="panel" onSubmit={save} noValidate aria-labelledby="details-title">
          <h2 id="details-title" className="panel-title">
            <UserIcon size={18} /> Your details
          </h2>
          {account.loading || !v ? (
            <Loading />
          ) : (
            <>
              <div className="form-grid">
                <Field label="Full name" htmlFor="ac-name" error={errors.fullName}>
                  <input id="ac-name" autoComplete="name" value={v.fullName} onChange={(e) => set('fullName', e.target.value)} />
                </Field>
                <Field label="Business name" htmlFor="ac-shop" error={errors.shopName}>
                  <input id="ac-shop" autoComplete="organization" value={v.shopName} onChange={(e) => set('shopName', e.target.value)} />
                </Field>
                <Field label="Type of business" htmlFor="ac-type">
                  <select id="ac-type" value={v.businessType} onChange={(e) => set('businessType', e.target.value)}>
                    {BUSINESS_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Shop phone for pickups" htmlFor="ac-phone" error={errors.shopPhone} hint="Shown only to shops you have an open deal with.">
                  <input id="ac-phone" inputMode="tel" autoComplete="tel-national" value={v.shopPhone} onChange={(e) => set('shopPhone', e.target.value)} />
                </Field>
                <div className="span-all">
                  <Field label="Full shop address" htmlFor="ac-address" error={errors.pickupAddress}>
                    <textarea id="ac-address" rows={2} value={v.pickupAddress} onChange={(e) => set('pickupAddress', e.target.value)} />
                  </Field>
                </div>
                <Field label="GSTIN (optional)" htmlFor="ac-gstin" error={errors.gstin}>
                  <input id="ac-gstin" value={v.gstin} onChange={(e) => set('gstin', e.target.value.toUpperCase())} />
                </Field>
              </div>
              <ErrorNote>{error}</ErrorNote>
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </>
          )}
        </form>

        <div className="side-col">
          <section className="panel" aria-labelledby="signin-title">
            <h2 id="signin-title" className="panel-title">
              <ShieldIcon size={18} /> Sign-in and security
            </h2>
            <dl className="info-rows">
              <div>
                <dt>Email</dt>
                <dd>{email || '—'}</dd>
              </div>
              <div>
                <dt>Mobile</dt>
                <dd>
                  {phone ? formatMobile(phone) : '—'}{' '}
                  <span className={`pill ${phoneVerified ? 'pill-ok' : 'pill-warn'}`}>{phoneVerified ? 'Verified' : 'Not verified'}</span>
                </dd>
              </div>
              <div>
                <dt>Sign-in methods</dt>
                <dd>{[hasPassword && 'Email and password', google && 'Google', phoneVerified && 'Mobile code'].filter(Boolean).join(', ') || '—'}</dd>
              </div>
            </dl>
            <div className="stack-actions">
              {!phoneVerified && phone && (
                <Link className="btn btn-ghost btn-small" to="/verify-mobile">
                  Verify mobile number
                </Link>
              )}
              <Link className="btn btn-ghost btn-small" to="/forgot-password">
                {hasPassword ? 'Change password' : 'Set a password'}
              </Link>
            </div>
          </section>

          <section className="panel" aria-labelledby="help-title">
            <h2 id="help-title" className="panel-title">
              <MailIcon size={18} /> Help
            </h2>
            <p className="muted small">Questions about an order, your account or a listing? Send us a message.</p>
            <Link className="btn btn-ghost btn-small" to="/contact">
              Contact us
            </Link>
          </section>

          <button
            type="button"
            className="btn btn-danger btn-block"
            onClick={async () => {
              navigate('/');
              await signOut();
            }}
          >
            <LogoutIcon size={18} />
            Sign out
          </button>
        </div>
      </div>
    </section>
  );
}
