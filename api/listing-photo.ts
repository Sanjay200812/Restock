import { createClient } from '@supabase/supabase-js';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * /api/listing-photo
 *   GET  ?id=<listing>&v=<photo time>  the listing's photo (cached for a long time; v changes with the photo)
 *   POST {listingId}  (signed-in seller)  makes a photo of the item with Gemini and returns it.
 *        The browser makes it small and saves it with set_listing_photo, so nothing
 *        here can write to the database, and the AI never sees anything but the item name.
 */
type Config = {
  url: string;
  publishableKey: string;
  geminiKey: string;
  models: string[];
  /** Local tests only: answer with this picture instead of calling Gemini. Never set on Vercel. */
  testImage?: string;
};

/** A small plain picture for the local browser test (a round shape on a light background). */
export const TEST_IMAGE = 'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAj0lEQVR4nO3YyxGAMAgE0BRmiRZmMTlZgR2E5WNcnJ3hCrwbnzHvSRXjc4FAAgkkUDTzOo917AOZlAzLB3JRYiwHKKxxmVBQUoObIFCJBjTZoEINYuoGKteYplaglzRrk0ACCSSQQJ1BdLOMEUS3DzGC6HbqQhPSqO1dljThLZrf9i5WrOyP/kMCCSRQU9ADSEFOkiDpyKkAAAAASUVORK5CYII=';

export const IMAGE_MODELS = ['gemini-3.1-flash-image', 'gemini-2.5-flash-image'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the AI is asked to draw. Only plain words of the item name and category. */
export function photoPrompt(name: string, category: string): string {
  const clean = (s: string) => s.replace(/[^\p{L}\p{M}\p{N}\s().,-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return [
    `A clear, realistic product photo of: ${clean(name)}${category ? ` (${clean(category.replace(/_/g, ' '))})` : ''}.`,
    'As sold in a small Indian shop. The item alone, centred, on a plain light background, soft daylight.',
    'No text, no labels with words, no brand logos, no people, no hands. Square picture.',
  ].join(' ');
}

export function listingPhoto(config: Config) {
  const budgets = new Map<string, { count: number; expires: number }>();
  const client = (token?: string) =>
    createClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
    });

  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (code: number, body: object) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (!config.url || !config.publishableKey) return send(503, { error: 'Photos are not set up.' });

    if (req.method === 'GET') {
      const id = new URL(req.url ?? '', 'http://x').searchParams.get('id') ?? '';
      if (!UUID.test(id)) return send(400, { error: 'Bad photo address.' });
      const { data, error } = await client().rpc('listing_photo', { p_listing_id: id });
      const photo = data as { mime?: string; data?: string } | null;
      if (error || !photo?.data || !/^image\/(jpeg|webp|png)$/.test(photo.mime ?? '')) {
        res.statusCode = 404;
        res.setHeader('Cache-Control', 'public, max-age=60');
        return res.end();
      }
      const bytes = Buffer.from(photo.data, 'base64');
      res.statusCode = 200;
      res.setHeader('Content-Type', photo.mime!);
      res.setHeader('Content-Length', String(bytes.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // The address carries the photo's time, so a new photo gets a new address.
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=2592000, immutable');
      return res.end(bytes);
    }

    if (req.method !== 'POST') return send(405, { error: 'Use GET or POST.' });
    const token = req.headers.authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!token || token.length > 8192) return send(401, { error: 'Please sign in again.' });
    let listingId = '';
    try {
      const existing = (req as IncomingMessage & { body?: unknown }).body;
      let value: unknown = existing;
      if (typeof existing === 'string') value = JSON.parse(existing);
      else if (existing === undefined) {
        let raw = '';
        for await (const chunk of req) {
          raw += chunk.toString();
          if (raw.length > 2048) return send(413, { error: 'Too long.' });
        }
        value = JSON.parse(raw);
      }
      listingId = String((value as { listingId?: unknown }).listingId ?? '');
    } catch {
      return send(400, { error: 'Bad request.' });
    }
    if (!UUID.test(listingId)) return send(400, { error: 'Bad request.' });

    const supabase = client(token);
    const { data: who, error: authError } = await supabase.auth.getUser(token);
    if (authError || !who.user) return send(401, { error: 'Please sign in again.' });

    // Only the seller's own listing (Row Level Security shows a shop its own listings).
    const { data: shopId } = await supabase.rpc('current_shop_id');
    const { data: listing } = await supabase.from('listings').select('id, name, category, shop_id').eq('id', listingId).maybeSingle();
    if (!listing || !shopId || listing.shop_id !== shopId) return send(404, { error: 'Listing not found in your shop.' });

    // A few pictures per shop every 10 minutes.
    const now = Date.now();
    for (const [k, b] of budgets) if (b.expires <= now) budgets.delete(k);
    const budget = budgets.get(who.user.id) ?? { count: 0, expires: now + 600_000 };
    if (budget.count >= 6) return send(429, { error: 'Too many pictures for now. Try again in a few minutes.' });
    budget.count += 1;
    budgets.set(who.user.id, budget);

    if (config.testImage) return send(200, { mime: 'image/png', data: config.testImage, model: 'local-test' });
    if (!config.geminiKey) return send(503, { error: 'Making pictures is not available right now.' });
    const prompt = photoPrompt(String(listing.name), String(listing.category ?? ''));
    const deadline = Date.now() + 45_000;
    for (const model of config.models) {
      const left = deadline - Date.now();
      if (left < 5_000) break;
      try {
        const r = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.geminiKey },
            signal: AbortSignal.timeout(Math.min(35_000, left)),
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1' } },
            }),
          },
        );
        if (!r.ok) {
          console.error('listing-photo:', model, r.status, (await r.text()).slice(0, 200));
          continue;
        }
        const body = await r.json();
        const part = (body.candidates?.[0]?.content?.parts ?? []).find(
          (p: { inlineData?: { mimeType?: string; data?: string } }) => p.inlineData?.data && /^image\//.test(p.inlineData.mimeType ?? ''),
        );
        if (part) return send(200, { mime: part.inlineData.mimeType, data: part.inlineData.data, model });
        console.error('listing-photo:', model, 'no image in answer');
      } catch (e) {
        console.error('listing-photo:', model, String(e).slice(0, 200));
      }
    }
    return send(502, { error: 'Could not make a picture right now. You can upload a photo instead.' });
  };
}

const handler = listingPhoto({
  url: process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '',
  publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '',
  geminiKey: process.env.GEMINI_API_KEY || '',
  models: [...new Set([process.env.GEMINI_IMAGE_MODEL || '', ...IMAGE_MODELS].filter(Boolean))],
});
export default handler;
