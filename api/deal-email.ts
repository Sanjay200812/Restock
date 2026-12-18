import { createClient } from '@supabase/supabase-js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import nodemailer from 'nodemailer';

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

/**
 * Gmail sends to any address without owning a domain (about 500 emails a day).
 * It needs a Google "app password" (Google Account > Security > App passwords),
 * never the normal Gmail password.
 */
function gmailSender(user: string, appPassword: string): SendMail {
  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass: appPassword.replace(/\s+/g, '') },
  });
  return async (mail) => {
    await transport.sendMail({ from: `StockLoop <${user}>`, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text });
  };
}

/** Gmail when it is set up, otherwise Resend, otherwise none. */
export function pickSender(config: Config): SendMail | null {
  if (config.gmailUser && config.gmailAppPassword) return gmailSender(config.gmailUser, config.gmailAppPassword);
  if (config.resendKey) return resendSender(config.resendKey, config.from);
  return null;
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

/** The emails for one event: who gets what. Pure, so it is easy to test. */
export function buildMails(event: DealEvent, d: DealInfo, siteUrl: string): Mail[] {
  const what = `${qty(d.quantity, d.unit)} of ${d.item_name}`;
  const isOrder = d.kind === 'order';
  const noun = isOrder ? 'order' : 'swap request';
  const extra = isOrder ? ` · ${rupees(d.total_price)} (pay at pickup)` : ` · in exchange for ${qty(d.offered_quantity, d.offered_unit)} of ${d.offered_item_name ?? ''}`;
  const deals = `${siteUrl.replace(/\/$/, '')}/deals`;
  const mails: Mail[] = [];
  const add = (to: string | null, subject: string, lines: string[], code?: string | null) => {
    if (!to) return;
    const text = [...lines, code ? `Pickup code: ${code}` : '', `Open My Deals: ${deals}`, '', 'StockLoop'].filter((l) => l !== '').join('\n');
    const html = `<!doctype html><html><body style="margin:0;background:#f4f6f3;font-family:Segoe UI,Arial,sans-serif;color:#1b2a22">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<div style="font-size:20px;font-weight:700;color:#14663f;margin-bottom:16px">StockLoop</div>
<div style="background:#fff;border-radius:14px;padding:22px;border:1px solid #e3e8e2">
<h1 style="font-size:19px;margin:0 0 12px">${esc(subject)}</h1>
${lines.map((l) => `<p style="margin:0 0 10px;line-height:1.5">${esc(l)}</p>`).join('\n')}
${code ? `<div style="margin:16px 0;padding:14px;border-radius:10px;background:#eef7f1;text-align:center"><div style="font-size:13px;color:#4a5a50">Pickup code</div><div style="font-size:30px;letter-spacing:8px;font-weight:700;color:#14663f">${esc(code)}</div><div style="font-size:13px;color:#4a5a50">Tell this code to the seller when you collect.</div></div>` : ''}
<a href="${esc(deals)}" style="display:inline-block;margin-top:8px;background:#1b7a4c;color:#fff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:600">Open My Deals</a>
</div>
<p style="font-size:12px;color:#6b7a70;margin-top:14px">You get this email because your shop has a deal on StockLoop. Payment happens in person at pickup.</p>
</div></body></html>`;
    mails.push({ to, subject, html, text });
  };

  switch (event) {
    case 'placed':
      add(d.buyer_email, `Your ${noun} is placed – waiting for ${d.seller_shop}`, [
        `We received your ${noun} for ${what}${extra}.`,
        `${d.seller_shop} will accept or decline it. We'll email you as soon as they do.`,
      ]);
      add(d.seller_email, `New ${noun} from ${d.buyer_shop}`, [
        `${d.buyer_shop} wants ${what}${extra}.`,
        'Open My Deals to accept or decline it.',
      ]);
      break;
    case 'accepted':
      add(
        d.buyer_email,
        `${d.seller_shop} accepted your ${noun}`,
        [
          `${what} is now held for you${isOrder ? ` · ${rupees(d.total_price)}, pay at pickup` : ''}.`,
          `Seller: ${d.seller_shop}${d.seller_phone ? ` · ${mobile(d.seller_phone)}` : ''}`,
          d.seller_address ? `Pickup address: ${d.seller_address}` : '',
          'Call the seller to fix a pickup time.',
        ].filter(Boolean),
        d.pickup_code,
      );
      add(d.seller_email, `You accepted ${d.buyer_shop}'s ${noun}`, [
        `${what} is held for ${d.buyer_shop}${d.buyer_phone ? ` (${mobile(d.buyer_phone)})` : ''}.`,
        'At pickup, ask the buyer for their 4-digit pickup code and enter it in My Deals to finish.',
      ]);
      break;
    case 'declined':
      add(d.buyer_email, `${d.seller_shop} could not take your ${noun}`, [
        `Your ${noun} for ${what} was declined. Nothing was charged.`,
        'Try another store in Find Stock.',
      ]);
      break;
    case 'cancelled': {
      const byBuyer = d.cancel_reason === 'cancelled_by_buyer';
      add(byBuyer ? d.seller_email : d.buyer_email, `${noun[0].toUpperCase()}${noun.slice(1)} cancelled: ${d.item_name}`, [
        `${byBuyer ? d.buyer_shop : d.seller_shop} cancelled the ${noun} for ${what}.`,
        byBuyer ? 'The stock is available again in your listing.' : 'Nothing was charged. Try another store in Find Stock.',
      ]);
      break;
    }
    case 'picked_up':
      add(d.buyer_email, `Completed: ${d.item_name} from ${d.seller_shop}`, [
        `You collected ${what}${isOrder ? ` for ${rupees(d.total_price)}` : ''}. Thank you for using StockLoop.`,
      ]);
      add(d.seller_email, `Completed: ${d.item_name} to ${d.buyer_shop}`, [
        `${d.buyer_shop} collected ${what}${isOrder ? `. Sale: ${rupees(d.total_price)}` : ''}.`,
      ]);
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
  // Without your own verified domain, Resend only sends from onboarding@resend.dev,
  // and only to the email address of your Resend account.
  from: process.env.EMAIL_FROM || 'StockLoop <onboarding@resend.dev>',
  siteUrl: process.env.SITE_URL || 'https://stock-loop.vercel.app',
});
export default handler;
