import { t } from '../lib/i18n';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { getMyProfile, sendSupportMessage, type SupportTopic } from '../lib/api';
import { friendlyError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { EMAIL_RE } from '../components/AccountForm';
import { ErrorNote, Field } from '../components/ui';
import { CheckIcon } from '../components/Icons';

const TOPICS: { value: SupportTopic; label: string }[] = [
  { value: 'order', label: 'An order or swap' },
  { value: 'account', label: 'My account or signing in' },
  { value: 'listing', label: 'Listing my stock' },
  { value: 'feedback', label: 'Feedback or an idea' },
  { value: 'other', label: 'Something else' },
];

const FAQ: [string, string][] = [
  ['How do I pay?', 'You pay the store directly when you pick up, in cash or UPI. StockLoop never takes payment.'],
  [
    'What happens after I order?',
    'The store accepts and holds the stock for you, or declines. You can follow every order in My Deals, and you see the pickup address and phone once it is accepted.',
  ],
  ['Can I order from several stores at once?', 'Yes. Add items from any store to your cart; each item becomes its own order with that store.'],
  ['How do I list my extra stock?', 'Create an account for your business, then use List Extra Stock. Your items appear to shops in your area straight away.'],
  ['Can I change my business details?', 'Yes, in My account: name, business name, type, address, shop phone and GSTIN.'],
];

export default function Contact() {
  const { session } = useSession();
  const [v, setV] = useState({ name: '', email: '', phone: '', topic: '' as SupportTopic | '', message: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof v, string>>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Signed in: fill in who you are.
  useEffect(() => {
    if (!session) return;
    void getMyProfile().then((p) => {
      if (p) setV((x) => ({ ...x, name: x.name || p.full_name, email: x.email || p.email || '', phone: x.phone || p.phone.replace(/^\+91/, '') }));
    });
  }, [session]);

  const set = (k: keyof typeof v, value: string) => setV((x) => ({ ...x, [k]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: typeof errors = {};
    if (v.name.trim().length < 2) errs.name = 'Enter your name.';
    if (!EMAIL_RE.test(v.email.trim())) errs.email = 'Enter a valid email address so we can reply.';
    if (v.phone.trim() && !normalizeMobile(v.phone)) errs.phone = 'Enter a 10-digit mobile number, or leave it empty.';
    if (!v.topic) errs.topic = 'Choose what your message is about.';
    if (v.message.trim().length < 10) errs.message = 'Write a little more (at least 10 characters).';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSending(true);
    setError(null);
    try {
      await sendSupportMessage({ ...v, topic: v.topic as SupportTopic });
      setSent(true);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="page" aria-labelledby="contact-title">
      <header className="page-head">
        <h1 id="contact-title">{t('Contact us')}</h1>
        <p className="lead">{t('Tell us what you need help with. We reply by email, usually within one working day.')}</p>
      </header>
      <div className="contact-grid">
        <div className="panel rise">
          {sent ? (
            <div className="sent">
              <span className="sent-icon" aria-hidden="true">
                <CheckIcon size={28} />
              </span>
              <h2>{t('Message sent')}</h2>
              <p className="muted">{t('Thanks,')}{' '}{v.name.trim().split(' ')[0]}{t('. We will reply to')}{' '}{v.email.trim()}.</p>
              <div className="stack-actions">
                <Link className="btn btn-primary" to="/">
                  {t('Back to Find Stock')}</Link>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setSent(false);
                    setV((x) => ({ ...x, topic: '', message: '' }));
                  }}
                >
                  {t('Send another message')}</button>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} noValidate aria-label={t('Contact form')}>
              <div className="form-grid">
                <Field label={t('Your name')} htmlFor="ct-name" error={errors.name}>
                  <input id="ct-name" autoComplete="name" value={v.name} onChange={(e) => set('name', e.target.value)} />
                </Field>
                <Field label={t('Email')} htmlFor="ct-email" error={errors.email}>
                  <input id="ct-email" type="email" autoComplete="email" value={v.email} onChange={(e) => set('email', e.target.value)} />
                </Field>
                <Field label={t('Mobile (optional)')} htmlFor="ct-phone" error={errors.phone}>
                  <input id="ct-phone" inputMode="tel" autoComplete="tel-national" value={v.phone} onChange={(e) => set('phone', e.target.value)} />
                </Field>
                <Field label={t('What is it about?')} htmlFor="ct-topic" error={errors.topic}>
                  <select id="ct-topic" value={v.topic} onChange={(e) => set('topic', e.target.value)}>
                    <option value="">{t('Choose…')}</option>
                    {TOPICS.map((x) => (
                      <option key={x.value} value={x.value}>
                        {t(x.label)}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="span-all">
                  <Field label={t('Message')} htmlFor="ct-message" error={errors.message} hint={`${v.message.trim().length} / 2000`}>
                    <textarea id="ct-message" rows={5} maxLength={2000} value={v.message} onChange={(e) => set('message', e.target.value)} />
                  </Field>
                </div>
              </div>
              <ErrorNote>{error}</ErrorNote>
              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={sending}>
                  {sending ? t('Sending…') : t('Send message')}
                </button>
              </div>
            </form>
          )}
        </div>
        <section className="faq" aria-labelledby="faq-title">
          <h2 id="faq-title">{t('Common questions')}</h2>
          {FAQ.map(([q, a]) => (
            <details key={q} className="faq-item">
              <summary>{t(q)}</summary>
              <p>{t(a)}</p>
            </details>
          ))}
        </section>
      </div>
    </section>
  );
}
