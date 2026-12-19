import { t } from '../lib/i18n';
import { useState } from 'react';
import { db } from '../lib/supabase';
import { friendlyAuthError } from '../lib/format';
import { firebaseEnabled, friendlyFirebaseError, signInWithGoogleViaFirebase } from '../lib/firebase';

/**
 * "Continue with Google". With Firebase set up, Google opens in a pop-up and
 * /api/firebase-session signs you in; otherwise Supabase's Google sign-in is used.
 * Either way, a Google account without a StockLoop business goes to /setup.
 */
export function GoogleButton({ onError, disabled }: { onError: (msg: string) => void; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    if (firebaseEnabled) {
      // Firebase opens Google in a small window; the page then signs you in to StockLoop.
      try {
        await signInWithGoogleViaFirebase();
      } catch (err) {
        onError(friendlyFirebaseError(err));
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      const { error } = await db().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/signin`, queryParams: { prompt: 'select_account' } },
      });
      if (error) throw error;
      // The browser is now on its way to Google.
    } catch (err) {
      onError(friendlyAuthError(err));
      setBusy(false);
    }
  }
  return (
    <button type="button" className="btn btn-google" onClick={() => void go()} disabled={busy || disabled}>
      <GoogleMark />
      {busy ? t('Opening Google…') : t('Continue with Google')}
    </button>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.8 6.1C12.3 13.5 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
      <path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6.1C1 16.5 0 20.1 0 24s1 7.5 2.6 10.8l7.8-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.4 0-11.7-4-13.6-9.8l-7.8 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}
