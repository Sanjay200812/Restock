/**
 * Search words for "Ask AI", shared by the browser and the /api/stock-assistant
 * server. No imports, so both can use it.
 *
 *  - aliases: other names or spellings of the SAME product ("take away box").
 *  - related: possible alternatives a shop could use instead ("food containers").
 *    These are search suggestions only, never a claim that anything is in stock.
 *
 * A listing is an exact match only when it has every word of the item (or of an
 * alias). One shared word such as "boxes" is never enough.
 */

export interface SearchIntent {
  query: string;
  quantity: number;
  unit: string;
  aliases: string[];
  related: string[];
}

/** The same product: every name in `terms` means the same thing. */
const BUILT_IN: { terms: string[]; related: string[] }[] = [
  { terms: ['takeaway boxes', 'take away boxes', 'takeaway containers', 'parcel boxes', 'to go boxes'], related: ['food containers', 'meal boxes', 'food packaging', 'paper containers'] },
  { terms: ['paper cups', 'disposable cups', 'tea cups'], related: ['plastic cups', 'paper glasses', 'cup lids'] },
  { terms: ['paper straws', 'drinking straws', 'straws'], related: ['plastic straws', 'stirrers'] },
  { terms: ['carry bags', 'plastic carry bags', 'poly bags'], related: ['paper bags', 'cloth bags'] },
  { terms: ['paper napkins', 'tissue paper', 'tissues'], related: ['kitchen towels', 'wet wipes'] },
  { terms: ['plastic spoons', 'disposable spoons'], related: ['wooden spoons', 'disposable forks'] },
  { terms: ['aluminium foil', 'aluminum foil', 'silver foil'], related: ['cling film', 'butter paper'] },
  { terms: ['sweet boxes', 'mithai boxes'], related: ['cake boxes', 'takeaway boxes'] },
  { terms: ['cake boxes'], related: ['sweet boxes', 'pastry boxes'] },
  { terms: ['sona masoori rice', 'sona masuri rice'], related: ['raw rice', 'basmati rice'] },
  { terms: ['rice', 'biyyam', 'chawal'], related: ['broken rice', 'poha'] },
  { terms: ['sunflower oil', 'refined sunflower oil'], related: ['groundnut oil', 'rice bran oil', 'palm oil'] },
  { terms: ['groundnut oil', 'peanut oil'], related: ['sunflower oil', 'gingelly oil'] },
  { terms: ['sugar', 'chakkera', 'cheeni'], related: ['jaggery', 'sugar cubes'] },
  { terms: ['tea powder', 'tea dust', 'chai patti'], related: ['tea bags', 'coffee powder'] },
  { terms: ['coffee powder', 'filter coffee'], related: ['instant coffee', 'tea powder'] },
  { terms: ['wheat flour', 'atta', 'godhuma pindi'], related: ['maida', 'rava'] },
  { terms: ['toor dal', 'kandi pappu', 'arhar dal'], related: ['moong dal', 'chana dal'] },
  { terms: ['poha', 'atukulu', 'flattened rice', 'aval'], related: ['puffed rice', 'rava'] },
  { terms: ['rava', 'sooji', 'semolina'], related: ['wheat flour', 'poha'] },
  { terms: ['bath soap', 'soap', 'sabun'], related: ['hand wash', 'body wash'] },
  { terms: ['eggs', 'gudlu'], related: [] },
  { terms: ['milk', 'palu', 'doodh'], related: ['milk powder', 'curd'] },
  { terms: ['bread', 'bread loaf'], related: ['buns', 'rusk'] },
];

/** "Boxes" → "box", "cups" → "cup", "batteries" → "battery". */
function singular(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 3 && /(xes|ches|shes|sses)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** Lowercase words, letters and digits only, singular. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .map(singular);
}

const squash = (text: string) => words(text).join('');

/**
 * Does this listing name mean this term? Every word of the term must be in the
 * name ("Takeaway boxes 500 ml" has "takeaway" and "box"). Spacing differences
 * count too ("take away box" = "takeaway box").
 */
export function nameHas(name: string, term: string): boolean {
  const want = words(term);
  if (!want.length) return false;
  const have = new Set(words(name));
  if (want.every((w) => have.has(w))) return true;
  const t = squash(term);
  return t.length >= 6 && squash(name).includes(t);
}

const same = (a: string, b: string) => squash(a) === squash(b);

/** Every product phrase we know, for telling "rice" apart from "rice bran oil". */
const KNOWN = [...new Set(BUILT_IN.flatMap((e) => [...e.terms, ...e.related]))];

/**
 * The listing is really another product that only contains the asked words:
 * "Rice bran oil" has "rice", but its last word (what it is) is "oil".
 */
function otherProduct(name: string, term: string): boolean {
  const want = words(term);
  const head = want[want.length - 1];
  return KNOWN.some((p) => {
    const pw = words(p);
    return pw.length > want.length && want.every((w) => pw.includes(w)) && pw[pw.length - 1] !== head && nameHas(name, p);
  });
}

/** The built-in names and alternatives for an item, if we know it. */
export function builtInTerms(query: string): { aliases: string[]; related: string[] } {
  const hit = BUILT_IN.find((e) => e.terms.some((x) => same(x, query)));
  if (!hit) return { aliases: [], related: [] };
  return { aliases: hit.terms.filter((x) => !same(x, query)), related: hit.related };
}

/** Clean a list of words from the AI: short plain phrases only, no repeats. */
export function cleanTerms(list: unknown, max = 6): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const v of list) {
    // Plain words only: anything with symbols is dropped, not repaired.
    if (typeof v !== 'string' || /[^\p{L}\p{M}\p{N}\s-]/u.test(v)) continue;
    const s = v.replace(/\s+/g, ' ').trim().toLowerCase();
    if (s.length < 2 || s.length > 40 || out.some((x) => same(x, s))) continue;
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/** AI words and built-in words together, the AI's first. */
export function mergeTerms(query: string, ai: { aliases?: unknown; related?: unknown }) {
  const known = builtInTerms(query);
  const aliases = cleanTerms([...cleanTerms(ai.aliases), ...known.aliases]).filter((x) => !same(x, query));
  const related = cleanTerms([...cleanTerms(ai.related), ...known.related], 8).filter(
    (x) => !same(x, query) && !aliases.some((a) => same(a, x)),
  );
  return { aliases, related };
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

export interface StockRow {
  id: string;
  name: string;
  unit: string;
  price_per_unit: number;
  quantity_available: number;
}

export interface Hit<R extends StockRow> {
  row: R;
  /** Enough for the quantity asked. */
  enough: boolean;
  /** The same item, but sold by another unit (8 pieces are not 8 packs). */
  otherUnit: boolean;
}

/**
 * Sort the area's stock into the item that was asked for and possible
 * alternatives. Everything shown comes from real listings; nothing is made up.
 */
export function sortStock<R extends StockRow>(rows: R[], intent: SearchIntent) {
  const exact: Hit<R>[] = [];
  const related: Hit<R>[] = [];
  if (!intent.query.trim()) return { exact, related };
  const asked = [intent.query, ...intent.aliases];
  for (const row of rows) {
    if (!(Number(row.quantity_available) > 0) || !Number.isFinite(Number(row.price_per_unit))) continue;
    const isItem = asked.some((term) => nameHas(row.name, term) && !otherProduct(row.name, term));
    const unitOk = !intent.unit || unitFamily(row.unit) === unitFamily(intent.unit);
    const hit = { row, enough: Number(row.quantity_available) >= intent.quantity, otherUnit: !unitOk };
    if (isItem && unitOk) exact.push(hit);
    else if (isItem || intent.related.some((term) => nameHas(row.name, term))) related.push(hit);
  }
  const order = (a: Hit<R>, b: Hit<R>) =>
    Number(b.enough) - Number(a.enough) || Number(a.otherUnit) - Number(b.otherUnit) || Number(a.row.price_per_unit) - Number(b.row.price_per_unit);
  return { exact: exact.sort(order).slice(0, 8), related: related.sort(order).slice(0, 6) };
}
