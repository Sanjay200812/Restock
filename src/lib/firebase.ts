import type { Auth, ConfirmationResult, RecaptchaVerifier } from 'firebase/auth';
import { db } from './supabase';

/**
 * Firebase sign-in (Google and mobile number + SMS code). Firebase proves who
 * you are; /api/firebase-session then opens your StockLoop session. Turned on
 * by the VITE_FIREBASE_* settings; without them the app uses Supabase sign-in.
 */
const env = import.meta.env;
const projectId = env.VITE_FIREBASE_PROJECT_ID as string | undefined;
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) || (projectId ? `${projectId}.firebaseapp.com` : undefined),
  projectId,
  appId: env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const firebaseEnabled = Boolean(config.apiKey && config.projectId && config.appId);

let authPromise: Promise<Auth> | null = null;
/** Loads Firebase only when someone signs in, so it does not slow the shop pages. */
function firebaseAuth(): Promise<Auth> {
  authPromise ??= (async () => {
    const [{ initializeApp }, { getAuth, useDeviceLanguage }] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    const auth = getAuth(initializeApp(config));
    useDeviceLanguage(auth);
    return auth;
  })();
  return authPromise;
}

export type FirebaseResult = { status: 'ok' } | { status: 'new'; phone: string } | { status: 'linked'; phone: string };

async function exchange(idToken: string, mode?: 'link-phone'): Promise<FirebaseResult> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (mode) {
    const { data } = await db().auth.getSession();
    if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  const res = await fetch('/api/firebase-session', { method: 'POST', headers, body: JSON.stringify({ idToken, mode }) });
  const body = (res.headers.get('content-type') ?? '').includes('json') ? await res.json() : {};
  if (!res.ok) throw new Error(body.error || 'Sign-in could not be finished. Please try again.');
  if (body.status === 'ok') {
    const { error } = await db().auth.verifyOtp({ token_hash: body.tokenHash, type: 'magiclink' });
    if (error) throw error;
  }
  // StockLoop keeps its own session; the Firebase one is not needed any more.
  void firebaseAuth().then((a) => a.signOut());
  return body as FirebaseResult;
}

export async function signInWithGoogleViaFirebase(): Promise<FirebaseResult> {
  const auth = await firebaseAuth();
  const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return exchange(await cred.user.getIdToken());
}

let verifier: RecaptchaVerifier | null = null;

/**
 * Sends the SMS code. `slotId` is an empty element on the page; each send gets a
 * brand-new box inside it, because Firebase can't reuse a reCAPTCHA box after
 * clear() — reusing it is what made "Send a new code" fail.
 */
export async function sendPhoneCode(phone: string, slotId: string): Promise<ConfirmationResult> {
  const auth = await firebaseAuth();
  const { RecaptchaVerifier, signInWithPhoneNumber } = await import('firebase/auth');
  try {
    verifier?.clear(); // the previous check may belong to a page that is gone
  } catch {
    /* already removed */
  }
  verifier = null;
  const slot = document.getElementById(slotId);
  if (!slot) throw new Error('Please reload the page and try again.');
  slot.replaceChildren();
  const box = document.createElement('div');
  slot.appendChild(box);
  verifier = new RecaptchaVerifier(auth, box, { size: 'invisible' });
  try {
    return await signInWithPhoneNumber(auth, phone, verifier);
  } catch (e) {
    // Firebase docs: reset the check after a failed send so the next try works.
    try {
      verifier.clear();
    } catch {
      /* ignore */
    }
    verifier = null;
    slot.replaceChildren();
    throw e;
  }
}

export async function confirmPhoneCode(confirmation: ConfirmationResult, code: string, mode?: 'link-phone'): Promise<FirebaseResult> {
  const cred = await confirmation.confirm(code);
  return exchange(await cred.user.getIdToken(), mode);
}

/** Plain-English messages for Firebase errors. */
export function friendlyFirebaseError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  const map: Record<string, string> = {
    'auth/invalid-verification-code': 'That code is not right. Check the SMS and try again.',
    'auth/code-expired': 'That code has expired. Tap "Send a new code".',
    'auth/too-many-requests': 'Too many tries. Please wait a few minutes and try again.',
    'auth/invalid-phone-number': 'Enter a valid 10-digit mobile number.',
    'auth/quota-exceeded': 'SMS limit reached for today. Sign in with email and password instead.',
    'auth/popup-closed-by-user': 'The Google window was closed before signing in.',
    'auth/cancelled-popup-request': 'The Google window was closed before signing in.',
    'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again.',
    'auth/unauthorized-domain': 'This website is not yet allowed in Firebase (Authentication > Settings > Authorized domains).',
    'auth/operation-not-allowed': 'This sign-in method is not turned on in Firebase yet.',
    'auth/captcha-check-failed': 'The security check failed. Reload the page and try again.',
    'auth/network-request-failed': 'Could not reach the sign-in service. Check your internet connection.',
    'auth/billing-not-enabled': 'SMS sign-in needs the Firebase Blaze plan. Use email and password for now.',
    'auth/operation-not-supported-in-this-environment': 'Mobile codes do not work on this address. Open the site at its normal web address.',
    'auth/admin-restricted-operation': 'SMS to this country is switched off in Firebase (SMS region policy).',
  };
  if (map[code]) return map[code];
  if (code.startsWith('auth/api-key-not-valid') || code.startsWith('auth/invalid-api-key')) {
    return 'Google and mobile sign-in are not available right now. Please use email and password.';
  }
  const msg = err instanceof Error ? err.message : '';
  // Never show raw "Firebase: Error (auth/...)" text to shop owners.
  return msg && !msg.startsWith('Firebase:') ? msg : 'Sign-in did not work. Please try again.';
}
