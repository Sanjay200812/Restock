import { createClient } from '@supabase/supabase-js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import nodemailer from 'nodemailer';
import { emailLang, qtyIn, texts, unitIn } from './_email-text.js';

/**
 * Order emails (sent through Gmail when GMAIL_USER + GMAIL_APP_PASSWORD are set,
 * otherwise through Resend).
 *
 * After a shop places, accepts, declines, cancels or completes a deal, the browser
 * posts { dealId, event } here with its StockLoop sign-in. This server:
 *   1. checks the sign-in and that the caller belongs to the deal's buyer or seller shop;
 *   2. checks the deal really is in the state the event says (no fake emails);
 *   3. records the email as sent (each email goes out once) and sends it.
 * The Supabase secret key and the Resend key stay on the server.
 */
export type DealEvent = 'placed' | 'accepted' | 'declined' | 'cancelled' | 'picked_up';
const EVENTS: DealEvent[] = ['placed', 'accepted', 'declined', 'cancelled', 'picked_up'];

type Config = {
  url: string;
  secretKey: string;
  resendKey: string;
  from: string;
  siteUrl: string;
  gmailUser?: string;
  gmailAppPassword?: string;
  /** Any other mail service with SMTP (Brevo, Zoho, Outlook, your host…). */
  smtp?: { host: string; port: number; user: string; pass: string };
  /** Force one: 'gmail' | 'smtp' | 'resend'. Empty = the first one that is set up. */
  provider?: string;
};
export type Mail = { to: string; subject: string; html: string; text: string };
type SendMail = (mail: Mail) => Promise<void>;

export type DealInfo = {
  deal_id: string;
  kind: 'order' | 'swap';
  status: 'pending' | 'held' | 'picked_up' | 'cancelled';
  cancel_reason: string | null;
  item_name: string;
  quantity: number;
  unit: string;
  total_price: number;
  offered_item_name: string | null;
  offered_quantity: number | null;
  offered_unit: string | null;
  buyer_shop: string;
  buyer_email: string | null;
  buyer_phone: string | null;
  seller_shop: string;
  seller_email: string | null;
  seller_phone: string | null;
  seller_address: string | null;
  pickup_code: string | null;
  /** The language each shop chose in the app: en, te or hi (empty = English). */
  buyer_lang?: string | null;
  seller_lang?: string | null;
};

const STATUS_FOR: Record<DealEvent, (d: DealInfo) => boolean> = {
  placed: (d) => d.status === 'pending',
  accepted: (d) => d.status === 'held',
  declined: (d) => d.status === 'cancelled' && d.cancel_reason === 'declined',
  cancelled: (d) => d.status === 'cancelled' && d.cancel_reason !== 'declined',
  picked_up: (d) => d.status === 'picked_up',
};

function resendSender(apiKey: string, from: string): SendMail {
  return async (mail) => {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  };
}

function smtpSender(opts: { host: string; port: number; user: string; pass: string }, from: string): SendMail {
  const transport = nodemailer.createTransport({
    host: opts.host,
    port: opts.port,
    secure: opts.port === 465,
    auth: { user: opts.user, pass: opts.pass },
  });
  return async (mail) => {
    await transport.sendMail({ from, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text });
  };
}

/**
 * Picks the email service. Change it any time in Vercel settings:
 *   gmail  – GMAIL_USER + GMAIL_APP_PASSWORD (a Google app password, not the Gmail password).
 *            Reaches any address, no domain needed, about 500 a day.
 *   smtp   – SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS (+ EMAIL_FROM) for any other service.
 *   resend – RESEND_API_KEY (+ EMAIL_FROM on a verified domain to reach everyone).
 * EMAIL_PROVIDER forces one; without it the first one that is set up is used, in that order.
 */
export function pickSender(config: Config): SendMail | null {
  const gmail = config.gmailUser && config.gmailAppPassword
    ? smtpSender({ host: 'smtp.gmail.com', port: 465, user: config.gmailUser, pass: config.gmailAppPassword.replace(/\s+/g, '') }, `StockLoop <${config.gmailUser}>`)
    : null;
  // SMTP_USER + SMTP_PASS with a Gmail address needs no host: it goes through Gmail
  // (the same set-up as Trinity Tech). Other services also set SMTP_HOST.
  const smtpUser = config.smtp?.user ?? '';
  const smtpHost = config.smtp?.host || (/@(gmail|googlemail)\.com$/i.test(smtpUser) ? 'smtp.gmail.com' : '');
  const smtp = smtpHost && smtpUser && config.smtp?.pass
    ? smtpSender(
        { host: smtpHost, port: config.smtp.host ? config.smtp.port : 465, user: smtpUser, pass: smtpHost === 'smtp.gmail.com' ? config.smtp.pass.replace(/\s+/g, '') : config.smtp.pass },
        config.from.includes('resend.dev') ? `StockLoop <${smtpUser}>` : config.from,
      )
    : null;
  const resend = config.resendKey ? resendSender(config.resendKey, config.from) : null;
  switch ((config.provider || '').trim().toLowerCase()) {
    case 'gmail':
      return gmail;
    case 'smtp':
      return smtp;
    case 'resend':
      return resend;
    default:
      return gmail ?? smtp ?? resend;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const rupees = (n: number) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const mobile = (p: string | null) => (p && /^\+91\d{10}$/.test(p) ? `+91 ${p.slice(3, 8)} ${p.slice(8)}` : p || '');
/** "1 pack", "3 packs", "2 kg" — the same wording the site uses. */
export function qty(n: number | null, unit: string | null): string {
  const count = Number(n);
  const u = (unit ?? '').trim();
  if (!u) return String(count);
  if (count === 1 || /^(kg|g|l|ml|m|cm)$/i.test(u) || /s$/i.test(u) || /\d/.test(u)) return `${count} ${u}`;
  if (/(x|ch|sh)$/i.test(u)) return `${count} ${u}es`;
  return `${count} ${u}s`;
}

/** The emails for one event: who gets what, each in its reader's language. Pure, so it is easy to test. */
export function buildMails(event: DealEvent, d: DealInfo, siteUrl: string): Mail[] {
  const isOrder = d.kind === 'order';
  const deals = `${siteUrl.replace(/\/$/, '')}/deals`;
  const mails: Mail[] = [];

  /** One email. write() gets the reader's wording and returns [subject, lines]. */
  const add = (
    to: string | null,
    langCode: string | null | undefined,
    write: (tx: ReturnType<typeof texts>, v: Record<string, string>) => [string, string[]],
    code?: string | null,
  ) => {
    if (!to) return;
    const lang = emailLang(langCode);
    const tx = texts(lang);
    const noun = tx(isOrder ? 'order' : 'swap');
    const v: Record<string, string> = {
      noun,
      Noun: noun.charAt(0).toUpperCase() + noun.slice(1),
      what: `${d.item_name} — ${qtyIn(lang, d.quantity, d.unit)}`,
      item: d.item_name,
      buyer: d.buyer_shop,
      seller: d.seller_shop,
      total: rupees(d.total_price),
    };
    const [subject, lines] = write(tx, v);
    // The same clear facts in every email, for buyer and seller alike.
    const unitPrice = isOrder && Number(d.quantity) > 0 ? Number(d.total_price) / Number(d.quantity) : 0;
    const facts: [string, string][] = [
      [tx('Item'), d.item_name],
      [tx('Quantity'), qtyIn(lang, d.quantity, d.unit)],
      ...(isOrder
        ? ([
            [tx('Price'), tx('priceLine', { price: rupees(unitPrice), unit: unitIn(lang, d.unit) })],
            [tx('Total'), tx('totalLine', { total: rupees(d.total_price) })],
          ] as [string, string][])
        : ([[tx('In exchange'), tx('exchangeLine', { item: d.offered_item_name ?? '', qty: qtyIn(lang, d.offered_quantity, d.offered_unit) })]] as [string, string][])),
      [`${tx('Buyer')} · ${tx('Seller')}`, `${d.buyer_shop} · ${d.seller_shop}`],
    ];
    const text = [
      ...lines,
      '',
      ...facts.map(([k, val]) => `${k}: ${val}`),
      code ? `${tx('Pickup code')}: ${code}` : '',
      '',
      `${tx('open')}: ${deals}`,
      '',
      'StockLoop',
    ].join('\n').replace(/\n{3,}/g, '\n\n');
    const html = `<!doctype html><html lang="${lang}"><body style="margin:0;background:#f4f6f3;font-family:Segoe UI,Nirmala UI,Noto Sans Telugu,Noto Sans Devanagari,Arial,sans-serif;color:#1b2a22">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<div style="font-size:20px;font-weight:700;color:#14663f;margin-bottom:16px">StockLoop</div>
<div style="background:#fff;border-radius:14px;padding:22px;border:1px solid #e3e8e2">
<h1 style="font-size:19px;margin:0 0 12px">${esc(subject)}</h1>
${lines.map((l) => `<p style="margin:0 0 10px;line-height:1.5">${esc(l)}</p>`).join('\n')}
<table style="width:100%;margin:12px 0;border-collapse:collapse;font-size:14px">${facts
      .map(([k, val]) => `<tr><td style="padding:6px 0;color:#4a5a50;width:38%;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;font-weight:600">${esc(val)}</td></tr>`)
      .join('')}</table>
${code ? `<div style="margin:16px 0;padding:14px;border-radius:10px;background:#eef7f1;text-align:center"><div style="font-size:13px;color:#4a5a50">${esc(tx('Pickup code'))}</div><div style="font-size:30px;letter-spacing:8px;font-weight:700;color:#14663f">${esc(code)}</div><div style="font-size:13px;color:#4a5a50">${esc(tx('codeHint'))}</div></div>` : ''}
<a href="${esc(deals)}" style="display:inline-block;margin-top:8px;background:#1b7a4c;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:600">${esc(tx('open'))}</a>
</div>
<p style="font-size:12px;color:#6b7a70;margin-top:14px">${esc(tx('footer'))}</p>
</div></body></html>`;
    mails.push({ to, subject, html, text });
  };

  const B = (w: Parameters<typeof add>[2], code?: string | null) => add(d.buyer_email, d.buyer_lang, w, code);
  const S = (w: Parameters<typeof add>[2]) => add(d.seller_email, d.seller_lang, w);

  // Every step emails both shops.
  switch (event) {
    case 'placed':
      B((tx, v) => [tx('placedBuyerSubject', v), [tx('placedBuyer1', v), tx('placedBuyer2', v)]]);
      S((tx, v) => [tx('placedSellerSubject', v), [tx('placedSeller1', v), tx('placedSeller2', v)]]);
      break;
    case 'accepted':
      B(
        (tx, v) => [
          tx('acceptedBuyerSubject', v),
          [
            tx('acceptedBuyer1', v),
            tx('sellerLine', v) + (d.seller_phone ? ` · ${mobile(d.seller_phone)}` : ''),
            d.seller_address ? tx('addressLine', { address: d.seller_address }) : '',
            tx('acceptedBuyer2', v),
          ].filter(Boolean),
        ],
        d.pickup_code,
      );
      S((tx, v) => [
        tx('acceptedSellerSubject', v),
        [tx('acceptedSeller1', v) + (d.buyer_phone ? ` (${mobile(d.buyer_phone)})` : ''), tx('acceptedSeller2', v)],
      ]);
      break;
    case 'declined':
      B((tx, v) => [tx('declinedBuyerSubject', v), [tx('declinedBuyer1', v), tx('tryAnother', v)]]);
      S((tx, v) => [tx('declinedSellerSubject', v), [tx('declinedSeller1', v)]]);
      break;
    case 'cancelled': {
      const byBuyer = d.cancel_reason === 'cancelled_by_buyer';
      const who = byBuyer ? d.buyer_shop : d.seller_shop;
      B((tx, v) => [
        tx('cancelledSubject', v),
        byBuyer
          ? [tx('youCancelled', v), tx('nothingCharged', v)]
          : [tx('theyCancelledYours', { ...v, who }), `${tx('nothingCharged', v)} ${tx('tryAnother', v)}`],
      ]);
      S((tx, v) => [
        tx('cancelledSubject', v),
        [byBuyer ? tx('buyerCancelled', { ...v, who }) : tx('youCancelledTheirs', v), tx('stockBack', v)],
      ]);
      break;
    }
    case 'picked_up':
      B((tx, v) => [tx('doneBuyerSubject', v), [tx('doneBuyer1', v)]]);
      S((tx, v) => [tx('doneSellerSubject', v), [tx('doneSeller1', v) + (isOrder ? ` ${tx('sale', v)}` : '')]]);
      break;
  }
  // Made-up store addresses (example.com, demo.com) are never mailed.
  return mails.filter((m) => !/@(example\.(com|org|net)|demo\.com)$/i.test(m.to));
}

export function dealEmail(config: Config, sendMail: SendMail | null = pickSender(config)) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (code: number, body: object) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST') return send(405, { error: 'Use POST.' });
    // Emails are optional: without the keys the site works and simply sends none.
    if (!config.url || !config.secretKey || !sendMail) return send(200, { sent: 0, reason: 'not-configured' });

    let body: { dealId?: unknown; event?: unknown };
    try {
      const existing = (req as IncomingMessage & { body?: unknown }).body;
      if (existing && typeof existing === 'object') body = existing as typeof body;
      else {
        let raw = typeof existing === 'string' ? existing : '';
        if (existing === undefined) {
          for await (const chunk of req) {
            raw += chunk.toString();
            if (raw.length > 2048) return send(413, { error: 'Too large.' });
          }
        }
        body = JSON.parse(raw);
      }
    } catch {
      return send(400, { error: 'Expected JSON.' });
    }
    const dealId = typeof body.dealId === 'string' && /^[0-9a-f-]{36}$/i.test(body.dealId) ? body.dealId : '';
    const event = EVENTS.find((e) => e === body.event);
    if (!dealId || !event) return send(400, { error: 'Unknown deal or event.' });

    const admin = createClient(config.url, config.secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const bearer = req.headers.authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
    const { data: who } = bearer ? await admin.auth.getUser(bearer) : { data: { user: null } };
    if (!who.user) return send(401, { error: 'Please sign in again.' });

    try {
      const { data, error } = await admin.rpc('deal_email_info', { p_deal_id: dealId, p_user_id: who.user.id });
      if (error) throw error;
      const info = (data as DealInfo[] | null)?.[0];
      if (!info) return send(404, { error: 'Deal not found.' });
      if (!STATUS_FOR[event](info)) return send(409, { error: 'The deal is not in that state.' });

      const mails = buildMails(event, info, config.siteUrl);
      if (!mails.length) return send(200, { sent: 0 });
      const { data: fresh, error: claimError } = await admin.rpc('claim_deal_email', { p_deal_id: dealId, p_event: event });
      if (claimError) throw claimError;
      if (!fresh) return send(200, { sent: 0, reason: 'already-sent' });

      const results = await Promise.allSettled(mails.map((m) => sendMail(m)));
      const sent = results.filter((r) => r.status === 'fulfilled').length;
      for (const r of results) if (r.status === 'rejected') console.error('deal-email:', String(r.reason).slice(0, 300));
      if (sent === 0) {
        await admin.rpc('release_deal_email', { p_deal_id: dealId, p_event: event });
        if (process.env.DEBUG_DEAL_EMAIL) console.error(results);
        return send(502, { error: 'The email could not be sent.' });
      }
      return send(200, { sent });
    } catch (e) {
      if (process.env.DEBUG_DEAL_EMAIL) console.error(e);
      return send(502, { error: 'The email could not be sent.' });
    }
  };
}

const handler = dealEmail({
  url: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '',
  secretKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  resendKey: process.env.RESEND_API_KEY || '',
  gmailUser: (process.env.GMAIL_USER || '').trim(),
  gmailAppPassword: process.env.GMAIL_APP_PASSWORD || '',
  smtp: {
    host: (process.env.SMTP_HOST || '').trim(),
    port: Number(process.env.SMTP_PORT) || 587,
    user: (process.env.SMTP_USER || '').trim(),
    pass: process.env.SMTP_PASS || '',
  },
  provider: process.env.EMAIL_PROVIDER || '',
  // Without your own verified domain, Resend only sends from onboarding@resend.dev,
  // and only to the email address of your Resend account.
  from: process.env.EMAIL_FROM || 'StockLoop <onboarding@resend.dev>',
  siteUrl: process.env.SITE_URL || 'https://stock-loop.vercel.app',
});
export default handler;
