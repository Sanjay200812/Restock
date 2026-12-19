/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { DEFAULT_MODELS, stockAssistant } from './api/stock-assistant.ts';
import { firebaseSession } from './api/firebase-session.ts';
import { dealEmail } from './api/deal-email.ts';
import { IMAGE_MODELS, listingPhoto, TEST_IMAGE } from './api/listing-photo.ts';

export default defineConfig(({ mode }) => {
  // Load every variable (no prefix filter) so the build can also use the names
  // the Vercel ↔ Supabase integration creates. Only browser-safe values are ever
  // copied into the bundle: the project URL, the PUBLISHABLE key and VITE_FIREBASE_*
  // (Firebase web config is public by design). Server keys are used only by the
  // local /api middleware below, never in the bundle.
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const supabaseUrl = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '';
  const publishableKey =
    env.VITE_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || '';
  if (publishableKey && !publishableKey.startsWith('sb_publishable_')) {
    throw new Error('The Supabase key given to the browser must be a publishable key (sb_publishable_...).');
  }

  // Firebase web settings (public). Also accepted under the plain names Firebase's
  // console shows (apiKey, authDomain, projectId, appId), as pasted into Vercel.
  // Values copied straight from the console's firebaseConfig snippet often keep their
  // quotes and trailing comma ("AIza...",), so those are stripped.
  const clean = (v?: string) => (v || '').trim().replace(/,$/, '').replace(/^["'`]|["'`]$/g, '').trim();
  const firebase = {
    apiKey: clean(env.VITE_FIREBASE_API_KEY || env.apiKey),
    authDomain: clean(env.VITE_FIREBASE_AUTH_DOMAIN || env.authDomain),
    projectId: clean(env.VITE_FIREBASE_PROJECT_ID || env.projectId),
    appId: clean(env.VITE_FIREBASE_APP_ID || env.appId),
  };

  return {
    plugins: [react(), {
      name: 'stockloop-local-api',
      configureServer(server) {
        const handler = stockAssistant({
          url: supabaseUrl,
          publishableKey,
          geminiKey: env.GEMINI_API_KEY || '',
          model: env.GEMINI_MODEL || DEFAULT_MODELS[0],
        });
        server.middlewares.use('/api/stock-assistant', (req, res) => { void handler(req, res); });
        // Local copy of the /api/firebase-session server function. The secret key stays in this
        // dev server process (like on Vercel); it is never put in the browser bundle.
        const firebaseApi = firebaseSession({
          url: supabaseUrl,
          secretKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '',
          projectId: clean(env.FIREBASE_PROJECT_ID) || firebase.projectId,
          phoneCode: env.PHONE_LOGIN_CODE || '123456',
        });
        server.middlewares.use('/api/firebase-session', (req, res) => { void firebaseApi(req, res); });
        const emailApi = dealEmail({
          url: supabaseUrl,
          secretKey: env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '',
          resendKey: env.RESEND_API_KEY || '',
          gmailUser: (env.GMAIL_USER || '').trim(),
          gmailAppPassword: env.GMAIL_APP_PASSWORD || '',
          smtp: { host: (env.SMTP_HOST || '').trim(), port: Number(env.SMTP_PORT) || 587, user: (env.SMTP_USER || '').trim(), pass: env.SMTP_PASS || '' },
          provider: env.EMAIL_PROVIDER || '',
          from: env.EMAIL_FROM || 'StockLoop <onboarding@resend.dev>',
          siteUrl: env.SITE_URL || 'http://127.0.0.1:5173',
        });
        server.middlewares.use('/api/deal-email', (req, res) => { void emailApi(req, res); });
        const photoApi = listingPhoto({
          url: supabaseUrl,
          publishableKey,
          geminiKey: env.GEMINI_API_KEY || '',
          models: [...new Set([env.GEMINI_IMAGE_MODEL || '', ...IMAGE_MODELS].filter(Boolean))],
          // The local browser test uses a fixed picture instead of Gemini.
          testImage: env.STOCKLOOP_TEST_PICTURES === '1' ? TEST_IMAGE : undefined,
        });
        server.middlewares.use('/api/listing-photo', (req, res) => { void photoApi(req, res); });
      },
    }],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(publishableKey),
      'import.meta.env.VITE_FIREBASE_API_KEY': JSON.stringify(firebase.apiKey),
      'import.meta.env.VITE_FIREBASE_AUTH_DOMAIN': JSON.stringify(firebase.authDomain),
      'import.meta.env.VITE_FIREBASE_PROJECT_ID': JSON.stringify(firebase.projectId),
      'import.meta.env.VITE_FIREBASE_APP_ID': JSON.stringify(firebase.appId),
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
