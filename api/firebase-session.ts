import { createClient } from '@supabase/supabase-js';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Firebase sign-in → StockLoop session.
 *
 * The browser signs in with Firebase (Google, or a mobile number + SMS code),
 * then posts the Firebase ID token here. This server:
 *   1. checks the token's signature, issuer, audience and age against Google's keys;
 *   2. finds the StockLoop login with that verified email or mobile number;
 *      (Google with no login yet: creates the login, then /setup asks for the business);
 *   3. returns a one-time sign-in code the browser exchanges for its Supabase session.
 * A mobile number with no account gets { status: 'new' } so the browser opens Create account.
 *
 * With a signed-in Supabase session and mode "link-phone", a verified number is
 * added to that login instead, so it can be used to sign in later.
 *
 * Mobile number sign-in does not send SMS: the browser posts { phone, code } and the
 * fixed code (PHONE_LOGIN_CODE, default 123456) stands in for the SMS code, for every number.
 *
 * The Supabase secret key is read only here, on the server. It never reaches the browser.
 */
type Config = { url: string; secretKey: string; projectId: string; phoneCode?: string };
export type FirebaseClaims = JWTPayload & {
  email?: string;
  email_verified?: boolean;
  phone_number?: string;
  name?: string;
  firebase?: { sign_in_provider?: string };
};
type Verify = (token: string) => Promise<FirebaseClaims>;

const GOOGLE_KEYS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export function firebaseVerifier(projectId: string): Verify {
  const keys = createRemoteJWKSet(new URL(GOOGLE_KEYS));
  return async (token) => {
    const { payload } = await jwtVerify(token, keys, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
      maxTokenAge: '10m',
    });
    if (!payload.sub) throw new Error('No subject');
    return payload as FirebaseClaims;
  };
}

/** +919848012345 from Firebase's E.164 number; null for anything that is not an Indian mobile. */
export function indianMobile(e164: string | undefined): string | null {
  return e164 && /^\+91[6-9]\d{9}$/.test(e164) ? e164 : null;
}

export function firebaseSession(config: Config, verify: Verify = firebaseVerifier(config.projectId)) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const send = (code: number, body: object) => {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST') return send(405, { error: 'Use POST.' });
    if (!config.url || !config.secretKey) {
      return send(503, { error: 'Sign-in is not set up yet. Use email and password instead.' });
    }
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return send(415, { error: 'Expected JSON.' });

    let body: { idToken?: unknown; mode?: unknown; phone?: unknown; code?: unknown };
    try {
      const existing = (req as IncomingMessage & { body?: unknown }).body;
      if (existing && typeof existing === 'object') body = existing as typeof body;
      else {
        let raw = typeof existing === 'string' ? existing : '';
        if (existing === undefined) {
          for await (const chunk of req) {
            raw += chunk.toString();
            if (raw.length > 8192) return send(413, { error: 'Too large.' });
          }
        }
        body = JSON.parse(raw);
      }
    } catch {
      return send(400, { error: 'Expected JSON.' });
    }
    const admin = createClient(config.url, config.secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    let phone: string | null = null;
    let email: string | null = null;
    let name = '';

    if (typeof body.phone === 'string') {
      // ---- mobile number + the fixed sign-in code
      phone = indianMobile(body.phone);
      if (!phone) return send(400, { error: 'Enter a valid 10-digit mobile number.' });
      const expected = (config.phoneCode || '123456').trim();
      if (typeof body.code !== 'string' || body.code.trim() !== expected) return send(401, { error: 'That code is not right. Check it and try again.' });
    } else {
      // ---- Google through Firebase
      const idToken = typeof body.idToken === 'string' && body.idToken.length < 8192 ? body.idToken : '';
      if (!idToken) return send(400, { error: 'Sign-in token missing.' });
      if (!config.projectId) return send(503, { error: 'Google sign-in is not set up yet. Use email and password instead.' });
      let claims: FirebaseClaims;
      try {
        claims = await verify(idToken);
      } catch {
        return send(401, { error: 'That sign-in has expired or is not valid. Please try again.' });
      }
      const provider = claims.firebase?.sign_in_provider;
      phone = provider === 'phone' ? indianMobile(claims.phone_number) : null;
      email = provider === 'google.com' && claims.email_verified && claims.email ? claims.email.toLowerCase() : null;
      name = claims.name ?? '';
      if (provider === 'phone' && !phone) return send(400, { error: 'Use an Indian mobile number (+91).' });
      if (!phone && !email) return send(400, { error: 'This sign-in method is not supported.' });
    }

    try {
      // ---- add a verified number to the signed-in login
      if (body.mode === 'link-phone') {
        if (!phone) return send(400, { error: 'Verify a mobile number.' });
        const bearer = req.headers.authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
        const { data: who } = bearer ? await admin.auth.getUser(bearer) : { data: { user: null } };
        if (!who.user) return send(401, { error: 'Please sign in again.' });
        const { data: owner } = await admin.rpc('find_login', { p_email: null, p_phone: phone });
        const other = (owner as { user_id: string }[] | null)?.find((r) => r.user_id !== who.user!.id);
        if (other) return send(409, { error: 'This mobile number belongs to another StockLoop account.' });
        const { error } = await admin.auth.admin.updateUserById(who.user.id, { phone, phone_confirm: true });
        if (error) throw error;
        return send(200, { status: 'linked', phone });
      }

      // ---- sign in
      const { data: found, error: findError } = await admin.rpc('find_login', { p_email: email, p_phone: phone });
      if (findError) throw findError;
      let login = (found as { user_id: string; email: string | null; phone_verified: boolean }[] | null)?.[0] ?? null;

      if (!login && phone) return send(200, { status: 'new', phone });
      if (!login && email) {
        const { data, error } = await admin.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: { full_name: name, name },
          app_metadata: { signed_up_with: 'firebase-google' },
        });
        if (error) throw error;
        login = { user_id: data.user.id, email, phone_verified: false };
      }
      if (!login?.email) return send(409, { error: 'This account has no email yet. Sign in with your email and password.' });
      // A number proven by its code becomes a verified sign-in number on the login.
      if (phone && !login.phone_verified) await admin.auth.admin.updateUserById(login.user_id, { phone, phone_confirm: true });

      const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email: login.email });
      if (linkError) throw linkError;
      return send(200, { status: 'ok', tokenHash: link.properties.hashed_token });
    } catch (e) {
      if (process.env.DEBUG_FIREBASE_SESSION) console.error(e);
      return send(502, { error: 'Sign-in could not be finished. Please try again.' });
    }
  };
}

const handler = firebaseSession({
  url: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '',
  secretKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  projectId: (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || process.env.projectId || '')
    .trim().replace(/,$/, '').replace(/^["'`]|["'`]$/g, '').trim(),
  phoneCode: process.env.PHONE_LOGIN_CODE || '123456',
});
export default handler;
