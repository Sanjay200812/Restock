import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/** True when both browser-safe settings are present. */
export const isConfigured = Boolean(url && key);

/**
 * Browser client. It only ever uses the publishable key, so every request is
 * limited by Row Level Security and the database functions' own checks.
 */
export const supabase: SupabaseClient | null = isConfigured
  ? createClient(url!, key!, {
      // PKCE: after Google sign-in, Supabase sends back a one-time code that only
      // this browser can exchange, instead of putting tokens in the URL.
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    })
  : null;

export function db(): SupabaseClient {
  if (!supabase) throw new Error('StockLoop is not connected to Supabase yet.');
  return supabase;
}
