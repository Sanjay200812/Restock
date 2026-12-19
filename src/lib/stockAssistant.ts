import { db } from './supabase';
import { builtInTerms, type SearchIntent } from './searchTerms';

export { unitFamily } from './searchTerms';

export type StockIntent = SearchIntent;

/** A real StockLoop listing, as shown on an "Ask AI" result card. */
export interface AssistantListing {
  id: string;
  shop_id: string;
  name: string;
  unit: string;
  price_per_unit: number;
  quantity_available: number;
  pickup_window: string | null;
  category?: string | null;
  photo_at?: string | null;
  shops: { name: string } | { name: string }[] | null;
}

export const shopNameOf = (row: AssistantListing) =>
  (Array.isArray(row.shops) ? row.shops[0]?.name : row.shops?.name) ?? '';

/** Ask the server to read the question: item, quantity, unit, other names and alternatives. */
export async function readQuestion(question: string, signal: AbortSignal): Promise<StockIntent> {
  const { data: { session } } = await db().auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session) headers.Authorization = 'Bearer ' + session.access_token;
  const res = await fetch('/api/stock-assistant', { method: 'POST', headers, body: JSON.stringify({ question }), signal });
  if (!res.headers.get('content-type')?.includes('application/json')) {
    throw new Error('AI search is not available. You can still use Find Stock.');
  }
  const body = (await res.json()) as Partial<StockIntent> & { error?: string };
  if (!res.ok) throw new Error(body.error || 'AI search is unavailable.');
  const quantity = Number(body.quantity);
  return {
    query: String(body.query ?? ''),
    quantity: Number.isInteger(quantity) && quantity > 0 ? quantity : 1,
    unit: String(body.unit ?? ''),
    aliases: Array.isArray(body.aliases) ? body.aliases.map(String) : [],
    related: Array.isArray(body.related) ? body.related.map(String) : [],
  };
}

/** Everything in stock in one area, read with the shopper's own sign-in (or as a visitor). */
export async function getAreaStock(areaId: string, signal?: AbortSignal): Promise<AssistantListing[]> {
  let q = db()
    .from('listings')
    .select('id, shop_id, name, unit, category, photo_at, price_per_unit, quantity_available, pickup_window, shops!inner(name)')
    .eq('area_id', areaId)
    .eq('status', 'active')
    .gt('quantity_available', 0)
    .order('price_per_unit')
    .order('id')
    .limit(500);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw new Error('Stock could not be checked. Please try again.');
  return (data ?? []) as AssistantListing[];
}

const FILLER = new Set(
  'need needs want wants have has get buy order looking for some the and with any please urgent urgently today kavali kaavali కావాలి naaku naku maaku maku ivvandi undi unda chahiye chaiye mujhe hume चाहिए मुझे हमें నాకు మాకు kg kgs gram grams litre litres liter liters ltr ml pack packs packet packets piece pieces pcs box bag bags bottle bottles dozen'.split(' '),
);

/** Item words from the shopper's own question: letters only, 4+ long, no filler or units. */
export function ownWords(question: string): string[] {
  const out = question
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .filter((w) => w.length >= 4 && !FILLER.has(w));
  return [...new Set(out)].slice(0, 5);
}

/** One question: what was asked, and the area's stock to sort. The AI never sees the stock. */
export async function askStockAssistant(question: string, areaId: string, signal: AbortSignal) {
  const intent = await readQuestion(question, signal);
  if (!intent.query) return { intent, rows: [] as AssistantListing[] };
  // The shopper's own words, as one phrase, also count as the item: "atukulu" finds
  // "Atukulu (poha)" even if the AI wrote "flattened rice". Never single words on
  // their own, so "takeaway" alone does not match "takeaway cups".
  const own = ownWords(question).join(' ');
  if (own && !intent.aliases.includes(own) && own !== intent.query.toLowerCase()) intent.aliases = [...intent.aliases, own];
  return { intent, rows: await getAreaStock(areaId, signal) };
}

/** A related search chip: the new item, keeping the quantity, unit and the original suggestions. */
export function searchFor(term: string, from: StockIntent): StockIntent {
  return { ...from, query: term, aliases: builtInTerms(term).aliases, related: from.related.filter((r) => r !== term) };
}
