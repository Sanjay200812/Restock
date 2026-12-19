import { createClient } from '@supabase/supabase-js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { mergeTerms } from '../src/lib/searchTerms.js';

type Config = { url: string; publishableKey: string; geminiKey: string; model: string };

/** Units the stores on StockLoop use. Anything else becomes "" (no unit filter). */
export const UNITS = ['kg', 'g', 'litre', 'ml', 'pack', 'packet', 'pouch', 'bag', 'box', 'piece', 'bottle', 'tin', 'carton', 'case', 'crate', 'strip', 'dozen', 'loaf'];
const UNIT_ALIASES: Record<string, string> = {
  kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg', grams: 'g', gram: 'g', gm: 'g', gms: 'g',
  l: 'litre', ltr: 'litre', liter: 'litre', liters: 'litre', litres: 'litre', millilitre: 'ml', milliliter: 'ml',
  packs: 'pack', packets: 'packet', pkt: 'packet', pouches: 'pouch', bags: 'bag', boxes: 'box', pieces: 'piece', pcs: 'piece',
  bottles: 'bottle', tins: 'tin', cartons: 'carton', cases: 'case', crates: 'crate', strips: 'strip', loaves: 'loaf',
};

export function parseStockIntent(raw: string) {
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object') throw new Error('Invalid response');
  const { query, quantity, unit, aliases, related } = value as Record<string, unknown>;
  if (typeof query !== 'string' || !Number.isInteger(quantity) || Number(quantity) < 1 || Number(quantity) > 100000 || typeof unit !== 'string') {
    throw new Error('Invalid response');
  }
  const u = unit.trim().toLowerCase();
  const cleanUnit = u === '' ? '' : UNITS.includes(u) ? u : UNIT_ALIASES[u];
  if (cleanUnit === undefined) throw new Error('Invalid unit');
  const clean = query.trim().replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length > 80) throw new Error('Invalid query');
  return { query: clean, quantity: Number(quantity), unit: cleanUnit, ...(clean ? mergeTerms(clean, { aliases, related }) : { aliases: [], related: [] }) };
}

const INSTRUCTION = [
  'You turn a shopkeeper\'s stock request into a search for a local wholesale marketplace in Andhra Pradesh, India. Never perform actions.',
  'Return the item as short plain English product words a kirana, bakery or packaging store would list, e.g. "sona masoori rice", "sunflower oil", "tea powder", "paper cups", "takeaway boxes".',
  'Translate Telugu, Hindi or mixed (Tenglish) words to English, e.g. biyyam = rice, nune = oil, kandi pappu = toor dal, chakkera = sugar, tea podi = tea powder.',
  'Remove locations, shop names, prices, budgets, greetings and the quantity from the item words.',
  'quantity: the whole number asked for, 1 if not given. unit: one of ' + UNITS.join(', ') + ' if the person said one (convert plurals and synonyms, e.g. packets = packet, litres = litre, kilos = kg), otherwise "".',
  'aliases: up to 4 other names or spellings for exactly the same product (e.g. takeaway boxes: "take away boxes", "parcel boxes"). Never a different product.',
  'related: up to 4 short search words for close alternatives a shop could use instead for the same purpose (e.g. takeaway boxes: "food containers", "meal boxes", "food packaging"). Nothing unrelated. These are search suggestions, not stock.',
  'Write aliases and related in plain English product words. You do not know what is in stock; never mention prices, shops or quantities in them.',
  'If the request is not about buying stock, or no item is named, return query "" and empty lists.',
].join(' ');

/** Fast models first; the next one is tried if one is slow, retired or unavailable. */
export const DEFAULT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];

/** Gemini 3 models take thinkingLevel; older ones refuse it, so it is sent only to 3.x. */
export function thinkingFor(model: string): Record<string, unknown> {
  return /^gemini-3\.[0-7]/.test(model) ? { thinkingConfig: { thinkingLevel: 'minimal' } } : {};
}

const TELUGU: Record<string, string> = {
  biyyam: 'rice', nune: 'oil', chakkera: 'sugar', uppu: 'salt', pappu: 'dal', 'kandi pappu': 'toor dal',
  'pesara pappu': 'moong dal', 'minapa pappu': 'urad dal', 'tea podi': 'tea powder', podi: 'powder', palu: 'milk',
  karam: 'chilli powder', pasupu: 'turmeric', gulla: 'eggs', 'godhuma pindi': 'wheat flour', ravva: 'rava',
  // Hindi in English letters
  chawal: 'rice', chaval: 'rice', tel: 'oil', cheeni: 'sugar', chini: 'sugar', namak: 'salt', aata: 'atta', atta: 'atta',
  sabun: 'soap', doodh: 'milk', 'chai patti': 'tea powder', haldi: 'turmeric', 'lal mirch': 'chilli powder', ande: 'eggs', sooji: 'rava',
};

/** Words typed in Telugu or Hindi script: items, units and filler words. */
const SCRIPT: Record<string, string> = {
  'బియ్యం': 'rice', 'నూనె': 'oil', 'చక్కెర': 'sugar', 'ఉప్పు': 'salt', 'పప్పు': 'dal', 'పాలు': 'milk', 'సబ్బు': 'soap',
  'టీ': 'tea', 'పొడి': 'powder', 'కారం': 'chilli powder', 'పసుపు': 'turmeric', 'గుడ్లు': 'eggs', 'రవ్వ': 'rava', 'అటుకులు': 'atukulu',
  'కిలో': 'kg', 'కిలోలు': 'kg', 'లీటరు': 'litre', 'లీటర్లు': 'litre', 'ప్యాక్': 'pack', 'ప్యాక్‌లు': 'pack', 'బాక్సులు': 'box', 'బాక్స్': 'box',
  'కావాలి': '', 'నాకు': '', 'మాకు': '', 'కొంచెం': '',
  'चावल': 'rice', 'तेल': 'oil', 'चीनी': 'sugar', 'नमक': 'salt', 'दाल': 'dal', 'आटा': 'atta', 'साबुन': 'soap', 'दूध': 'milk',
  'चाय': 'tea', 'पत्ती': 'powder', 'हल्दी': 'turmeric', 'मिर्च': 'chilli powder', 'अंडे': 'eggs', 'सूजी': 'rava', 'पोहा': 'poha',
  'किलो': 'kg', 'लीटर': 'litre', 'पैक': 'pack', 'बॉक्स': 'box', 'चाहिए': '', 'मुझे': '', 'हमें': '', 'को': '', 'का': '', 'की': '',
};
const FILLER = /\b(rolls?|sheets?|nos|units?|i|we|me|my|need|needs|want|wants|wanted|please|pls|plz|give|get|buy|send|some|of|the|a|an|for|urgent|urgently|today|now|kavali|kaavali|naaku|naku|maaku|chahiye|chaiye|mujhe|hume|humein|hamein|ko|ka|ki|ke|aur|required|require|looking|have|has|any|is|there|available|stock|shop|shops|near|nearby|in|at|to|and|with)\b/gi;

/**
 * Reads "I need 10 kg sona masoori rice" without the AI service, so the box still
 * works when Gemini is down or busy: number, unit, then the item words.
 */
export function guessIntent(question: string) {
  let text = ' ' + question.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s.-]/gu, ' ') + ' ';
  // Script words are whole words between spaces (\b only works for English letters).
  text = text.split(/\s+/).map((w) => (w in SCRIPT ? SCRIPT[w] : w)).join(' ');
  for (const [te, en] of Object.entries(TELUGU).sort((a, b) => b[0].length - a[0].length)) text = text.replace(new RegExp(`\\b${te}\\b`, 'g'), en);
  let quantity = 1;
  let unit = '';
  const unitWords = [...UNITS, ...Object.keys(UNIT_ALIASES)].sort((a, b) => b.length - a.length).join('|');
  const m = text.match(new RegExp(`(\\d{1,6})\\s*(${unitWords})?\\b`));
  if (m) {
    quantity = Math.max(1, Math.min(100000, Number(m[1])));
    if (m[2]) unit = UNITS.includes(m[2]) ? m[2] : UNIT_ALIASES[m[2]] ?? '';
    text = text.replace(m[0], ' ');
  }
  const query = text.replace(FILLER, ' ').replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  // Without the AI, other names and alternatives come from the built-in list.
  return { query, quantity, unit, ...(query ? mergeTerms(query, {}) : { aliases: [], related: [] }) };
}

export function stockAssistant(config: Config) {
  const budgets = new Map<string, { count: number; expires: number }>();
  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (code: number, body: object) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST') return send(405, { error: 'Use POST.' });
    // Without GEMINI_API_KEY the built-in reader answers on its own.
    const token = req.headers.authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (token && token.length > 8192) return send(401, { error: 'Sign in again to use AI search.' });
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
      return send(415, { error: 'Expected JSON.' });
    }
    let question: string;
    try {
      const existing = (req as IncomingMessage & { body?: unknown }).body;
      let value: unknown = existing;
      if (typeof existing === 'string') {
        if (existing.length > 4096) return send(413, { error: 'Question is too long.' });
        value = JSON.parse(existing);
      } else if (existing === undefined) {
        let raw = '';
        for await (const chunk of req) {
          raw += chunk.toString();
          if (Buffer.byteLength(raw) > 4096) return send(413, { error: 'Question is too long.' });
        }
        value = JSON.parse(raw);
      }
      question = (value as { question: string }).question.trim();
      if (!question || question.length > 300) throw new Error('Invalid input');
    } catch {
      return send(400, { error: 'Enter a stock question under 300 characters.' });
    }
    try {
      // Signed-in shops get 8 questions a minute; visitors 4 per connection.
      let who = '';
      let limit = 4;
      if (token && config.url && config.publishableKey) {
        const supabase = createClient(config.url, config.publishableKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        const { data, error } = await supabase.auth.getUser(token);
        if (error || !data.user) return send(401, { error: 'Sign in again to use AI search.' });
        who = data.user.id;
        limit = 8;
      } else {
        const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
        who = 'ip:' + (fwd || req.socket?.remoteAddress || 'unknown');
      }
      const now = Date.now();
      for (const [key, state] of budgets) if (state.expires <= now) budgets.delete(key);
      const budget = budgets.get(who) ?? { count: 0, expires: now + 60_000 };
      if (budget.count >= limit || budgets.size >= 2000 && !budgets.has(who)) {
        return send(429, { error: 'Too many requests. Try again in a minute.' });
      }
      budget.count += 1;
      budgets.set(who, budget);
      const models = config.geminiKey ? [...new Set([config.model, ...DEFAULT_MODELS].filter(Boolean))] : [];
      let raw: string | undefined;
      let busy = false;
      // At most about 12 seconds on Google in total, then the built-in reader answers.
      const deadline = Date.now() + 12_000;
      for (const model of models) {
        const left = deadline - Date.now();
        if (left < 1_500) break;
        try {
          const response = await fetch(
            'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.geminiKey },
              signal: AbortSignal.timeout(Math.min(8_000, left)),
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: INSTRUCTION }] },
                contents: [{ role: 'user', parts: [{ text: question }] }],
                generationConfig: {
                  temperature: 0,
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: 'OBJECT',
                    required: ['query', 'quantity', 'unit', 'aliases', 'related'],
                    properties: {
                      query: { type: 'STRING' },
                      quantity: { type: 'INTEGER' },
                      unit: { type: 'STRING' },
                      aliases: { type: 'ARRAY', items: { type: 'STRING' } },
                      related: { type: 'ARRAY', items: { type: 'STRING' } },
                    },
                  },
                  ...thinkingFor(model),
                },
              }),
            },
          );
          if (!response.ok) {
            busy = busy || response.status === 429;
            console.error('stock-assistant:', model, response.status, (await response.text()).slice(0, 200));
            continue;
          }
          const body = await response.json();
          raw = body.candidates?.[0]?.content?.parts?.find((part: { text?: string; thought?: boolean }) => part.text && !part.thought)?.text;
          if (typeof raw === 'string') break;
        } catch (e) {
          // Timed out or network error: try the next model.
          console.error('stock-assistant:', model, String(e).slice(0, 200));
        }
      }
      if (typeof raw === 'string') {
        try {
          return send(200, parseStockIntent(raw));
        } catch (e) {
          console.error('stock-assistant: unreadable answer', String(e).slice(0, 100));
        }
      }
      // The AI service failed or answered badly: read the request ourselves.
      void busy;
      return send(200, guessIntent(question));
    } catch (e) {
      console.error('stock-assistant:', String(e).slice(0, 200));
      return send(200, guessIntent(question));
    }
  };
}

const handler = stockAssistant({
  url: process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '',
  publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '',
  geminiKey: process.env.GEMINI_API_KEY || '',
  model: process.env.GEMINI_MODEL || DEFAULT_MODELS[0],
});
export default handler;
