import { createClient } from '@supabase/supabase-js';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * /api/listing-photo?id=<listing>&v=<photo time>
 * Serves a listing's photo (uploaded by the seller). Cached for a long time;
 * v changes whenever the photo changes, so a new photo gets a new address.
 */
type Config = { url: string; publishableKey: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function listingPhoto(config: Config) {
  const client = () =>
    createClient(config.url, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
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

    return send(405, { error: 'Use GET.' });
  };
}

const handler = listingPhoto({
  url: process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '',
  publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '',
});
export default handler;
