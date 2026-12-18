/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // Load every variable (no prefix filter) so the build can also use the names
  // the Vercel ↔ Supabase integration creates. Only the two browser-safe values
  // below are ever copied into the bundle: the project URL and the PUBLISHABLE
  // key. Secret keys (service_role, secret, JWT secret, Postgres) are never read.
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const supabaseUrl = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '';
  const publishableKey =
    env.VITE_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || '';
  if (publishableKey && !publishableKey.startsWith('sb_publishable_')) {
    throw new Error('The Supabase key given to the browser must be a publishable key (sb_publishable_...).');
  }

  return {
    plugins: [react()],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(publishableKey),
    },
    server: { port: 5173, host: '127.0.0.1' },
    test: {
      environment: 'node',
      include: ['tests/**/*.test.{ts,tsx}'],
      testTimeout: 30_000,
      hookTimeout: 60_000,
      // Database tests each create their own throwaway database.
      fileParallelism: true,
    },
  };
});
