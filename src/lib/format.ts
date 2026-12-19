import { currentLang, t } from './i18n';
import type { CancelReason, Condition, Deal, DealStatus } from './types';

const rupee = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });

export function formatRupees(value: number | string): string {
  const n = typeof value === 'string' ? Number(value) : value;
  return rupee.format(Number.isFinite(n) ? n : 0).replace(/\.00$/, '');
}

export function plural(n: number, unit: string): string {
  return `${n} ${t(n === 1 ? unit : unitPlural(unit))}`;
}

/** One clear form everywhere: "Bath soap (pack of 4) — 3 packs". */
export function itemQty(item: string, n: number, unit: string): string {
  return `${item} — ${plural(n, unit)}`;
}

/** "pack" → "packs", "box" → "boxes"; "kg", "pcs" and "pack of 5" stay as they are. */
export function unitPlural(unit: string): string {
  const u = unit.trim();
  if (!u || /^(kg|g|l|ml|m|cm)$/i.test(u) || /s$/i.test(u) || /\d/.test(u)) return u;
  if (/(x|ch|sh)$/i.test(u)) return `${u}es`;
  return `${u}s`;
}

/** Common units, so a quantity always reads like "3 packs" or "2 kg". */
export const UNITS = ['piece', 'pack', 'packet', 'pouch', 'box', 'bottle', 'bag', 'carton', 'crate', 'can', 'tin', 'jar', 'loaf', 'strip', 'dozen', 'kg', 'g', 'litre', 'ml'];

/** Validate a unit. It must be a word (pack, kg), not a number. */
export function unitError(raw: string): string | null {
  const u = raw.trim();
  if (!u) return 'Choose a unit, like pack or kg.';
  if (!/\p{L}/u.test(u)) return 'A unit is a word like pack, box or kg. Put the number in Quantity.';
  if (/^\d/.test(u)) return 'Start the unit with a word, like "pack of 5". Put how many in Quantity.';
  return null;
}

export const conditionLabels: Record<Condition, string> = {
  new: 'New',
  like_new: 'Like new',
  good: 'Good',
  used: 'Used',
};

export const statusLabels: Record<DealStatus, string> = {
  pending: 'Waiting for Seller',
  held: 'Held for Pickup',
  picked_up: 'Picked Up',
  cancelled: 'Cancelled',
};

/** Text icon shown next to each status so it never relies on colour alone. */
export const statusIcons: Record<DealStatus, string> = {
  pending: '⏳',
  held: '📦',
  picked_up: '✔',
  cancelled: '✖',
};

export function cancelReasonLabel(reason: CancelReason | null): string {
  switch (reason) {
    case 'declined':
      return 'Declined by the seller';
    case 'cancelled_by_buyer':
      return 'Cancelled by the buyer';
    case 'cancelled_by_seller':
      return 'Cancelled by the seller';
    case 'expired':
      return 'Not collected by the collect-by time, so the kept stock was released';
    default:
      return 'Cancelled';
  }
}

export type Role = 'buyer' | 'seller';

export function roleIn(deal: Pick<Deal, 'buyer_shop_id' | 'seller_shop_id'>, myShopId: string): Role | null {
  if (deal.seller_shop_id === myShopId) return 'seller';
  if (deal.buyer_shop_id === myShopId) return 'buyer';
  return null;
}

export interface NextStep {
  /** Who needs to act next. */
  actor: 'you' | 'other' | 'nobody';
  text: string;
}

/** Plain-language "who needs to act next" for a deal, from the viewer's side. */
export function nextStep(
  deal: Pick<Deal, 'status' | 'buyer_shop_id' | 'seller_shop_id' | 'kind'>,
  myShopId: string,
  names: { buyer: string; seller: string } = { buyer: t('the buyer'), seller: t('the seller') },
): NextStep {
  const role = roleIn(deal, myShopId);
  switch (deal.status) {
    case 'pending':
      return role === 'seller'
        ? { actor: 'you', text: deal.kind === 'swap' ? t('Your turn: accept or decline this swap.') : t('Your turn: accept or decline this order.') }
        : { actor: 'other', text: t('Waiting for {shop} to accept or decline.', { shop: names.seller }) };
    case 'held':
      return role === 'seller'
        ? { actor: 'you', text: t('Stock is kept ready. When {shop} comes to collect it, ask for their 4-digit pickup code and enter it below.', { shop: names.buyer }) }
        : {
            actor: 'you',
            text:
              deal.kind === 'swap'
                ? t('Go to {shop} to collect it, give your swap items and tell them your pickup code.', { shop: names.seller })
                : t('Go to {shop} to collect it, pay at pickup and tell them your pickup code.', { shop: names.seller }),
          };
    case 'picked_up':
      return { actor: 'nobody', text: 'Done. Nothing more to do.' };
    case 'cancelled':
      return { actor: 'nobody', text: 'Cancelled. Nothing more to do.' };
  }
}

/** Validate a quantity typed by a user. Returns an error message or null. */
export function quantityError(raw: string, max?: number, unit = 'units'): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') return 'Enter a quantity.';
  if (!/^\d+$/.test(trimmed)) return 'Enter a whole number, like 1, 2 or 10.';
  const n = Number(trimmed);
  if (n <= 0) return 'Quantity must be at least 1.';
  if (max !== undefined && n > max) return t('Only {what} available.', { what: plural(max, unit) });
  return null;
}

/** Validate a price in rupees. Returns an error message or null. */
export function priceError(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') return 'Enter a price (0 if free).';
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return 'Enter a price like 100 or 99.50.';
  if (Number(trimmed) > 10_000_000) return 'Price is too large.';
  return null;
}

export function formatDateTime(iso: string): string {
  const locale = { en: 'en-IN', te: 'te-IN-u-nu-latn', hi: 'hi-IN-u-nu-latn' }[currentLang()];
  // Telugu and Hindi use the 24-hour clock, so no English AM/PM appears.
  return new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', ...(currentLang() === 'en' ? {} : { hourCycle: 'h23' as const }) });
}

/** Turn a database / network error into something a shop owner can read. */
export function friendlyError(err: unknown): string {
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err);
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Could not reach StockLoop. Check your internet connection and try again.';
  if (/JWT|not authenticated|Please sign in/i.test(msg)) return 'Please sign in again.';
  if (/invalid input syntax for type integer/i.test(msg)) return 'Enter a whole number.';
  if (/permission denied/i.test(msg)) return 'You do not have permission to do that.';
  return msg || 'Something went wrong. Please try again.';
}

/** Same rules as public.normalize_in_mobile() in the database: an Indian mobile number, returned as +91XXXXXXXXXX. */
export function normalizeMobile(input: string): string | null {
  const d = input.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(d)) return '+91' + d;
  if (/^0[6-9]\d{9}$/.test(d)) return '+91' + d.slice(1);
  if (/^91[6-9]\d{9}$/.test(d)) return '+' + d;
  return null;
}

/** "+919848012345" → "+91 98480 12345" */
export function formatMobile(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** GSTIN is optional. Returns an error message, or null when it is empty or looks valid. */
export function gstinError(input: string): string | null {
  const v = input.replace(/\s/g, '').toUpperCase();
  if (!v) return null;
  return GSTIN.test(v) ? null : 'GSTIN should be 15 characters, like 37ABCDE1234F1Z5. Leave it empty if you do not have one.';
}

/** Plain-English messages for Supabase Auth errors (sign in, sign up, password reset). */
export function friendlyAuthError(err: unknown): string {
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : String(err);
  const phone = friendlyPhoneError(msg);
  if (phone) return phone;
  if (/Invalid login credentials/i.test(msg)) return 'Email or password is wrong. If you signed up with Google, use "Continue with Google".';
  if (/Email not confirmed/i.test(msg)) return 'Please confirm your email first: open the link we sent you.';
  if (/already registered|already been registered|User already exists/i.test(msg)) return 'An account with this email already exists. Sign in instead.';
  if (/provider is not enabled|Unsupported provider/i.test(msg)) return 'This sign-in option is not switched on yet. Try another option.';
  if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Please wait a minute and try again.';
  if (/Password should be|weak password/i.test(msg)) return msg;
  return friendlyError(err);
}

/** Plain-English messages for phone (SMS code) sign-in errors; falls back to friendlyAuthError. */
export function friendlyPhoneError(msg: string): string | null {
  if (/Signups not allowed for otp|User not found/i.test(msg)) return 'No account uses this mobile number yet. Create an account first.';
  if (/Token has expired or is invalid|invalid otp|otp_expired/i.test(msg)) return 'That code is wrong or has expired. Check the SMS or send a new code.';
  if (/Unsupported phone provider|phone provider|sms/i.test(msg) && /not enabled|disabled|unsupported/i.test(msg)) return 'Mobile number sign-in is not switched on yet. Use Google or email for now.';
  if (/Invalid phone number/i.test(msg)) return 'Enter a valid 10-digit mobile number.';
  return null;
}
