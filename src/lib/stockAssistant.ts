import { db } from './supabase';

export interface StockIntent { query: string; quantity: number; unit: string }
export interface AssistantListing {
  id: string;
  shop_id: string;
  name: string;
  unit: string;
  price_per_unit: number;
  quantity_available: number;
  shops: { name: string } | { name: string }[] | null;
}

/** Same family of unit: "packets" = "packet" = "pack" = "pouch", "liters" = "litre", "kgs" = "kg". */
export function unitFamily(raw: string): string {
  const u = raw.trim().toLowerCase().replace(/\.$/, '');
  if (/^(packs?|packets?|pkts?|pouch(es)?)$/.test(u)) return 'pack';
  if (/^(l|ltrs?|liters?|litres?)$/.test(u)) return 'litre';
  if (/^(kgs?|kilos?|kilograms?)$/.test(u)) return 'kg';
  if (/^(g|gms?|grams?)$/.test(u)) return 'g';
  if (/^(pcs|pieces?)$/.test(u)) return 'piece';
  if (u === 'boxes') return 'box';
  if (u === 'loaves') return 'loaf';
  return u.replace(/(es|s)$/, '');
}

export function filterStockResults(rows: AssistantListing[], intent: StockIntent) {
  if (!intent.query) return [];
  return rows
    .filter((row) => Number.isFinite(Number(row.price_per_unit)) && Number(row.quantity_available) >= intent.quantity &&
      (!intent.unit || unitFamily(row.unit) === unitFamily(intent.unit)))
    .slice(0, 6);
}

export async function askStockAssistant(question: string, areaId: string, signal: AbortSignal) {
  const { data: { session } } = await db().auth.getSession();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (session) headers.Authorization = 'Bearer ' + session.access_token;
  const res = await fetch('/api/stock-assistant', {
    method: 'POST',
    headers,
    body: JSON.stringify({ question }),
    signal,
  });
  if (!res.headers.get('content-type')?.includes('application/json')) {
    throw new Error('AI search is not available. You can still use Find Stock.');
  }
  const intent = await res.json() as StockIntent & { error?: string };
  if (!res.ok) throw new Error(intent.error || 'AI search is unavailable.');
  if (!intent.query) return { intent, rows: [] };

  // Use the existing signed-in browser client and its RLS rules. The AI never gets inventory data.
  const words = intent.query.split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length || !Number.isInteger(intent.quantity) || intent.quantity < 1) {
    throw new Error('Could not understand that request.');
  }
  const base = () =>
    db().from('listings')
      .select('id, shop_id, name, unit, price_per_unit, quantity_available, shops!inner(name)')
      .eq('area_id', areaId)
      .eq('status', 'active')
      .gte('quantity_available', intent.quantity)
      .order('price_per_unit')
      .order('id')
      .limit(75);
  const safe = (w: string) => w.replace(/[^\p{L}\p{M}\p{N}-]/gu, '');
  // Every word first ("sona masoori rice"); if nothing has them all, any longer word ("rice").
  let lookup = base();
  for (const word of words) lookup = lookup.ilike('name', '%' + safe(word) + '%');
  let { data, error } = await lookup.abortSignal(signal);
  if (!error && !data?.length && words.length > 1) {
    const loose = words.map(safe).filter((w) => w.length >= 3);
    if (loose.length) ({ data, error } = await base().or(loose.map((w) => `name.ilike.%${w}%`).join(',')).abortSignal(signal));
  }
  if (error) throw new Error('Stock could not be checked. Please try again.');
  return { intent, rows: filterStockResults((data ?? []) as AssistantListing[], intent) };
}
