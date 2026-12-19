import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

/**
 * Several StockLoop accounts in one browser (like Gmail's "Add another account").
 *
 * Every account here has signed in on this browser itself; nothing lets you open an
 * account you have not signed in to. We keep each account's sign-in (the same kind
 * of data Supabase already keeps in this browser for the active account) so you can
 * switch without typing the password again. Signing out of an account removes it.
 */
export interface SavedAccount {
  userId: string;
  email: string | null;
  shopName: string | null;
  accessToken: string;
  refreshToken: string;
}

const KEY = 'stockloop-accounts';
const MAX = 5;

export function savedAccounts(): SavedAccount[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((a) => a && typeof a.userId === 'string' && typeof a.refreshToken === 'string') : [];
  } catch {
    return [];
  }
}

function write(list: SavedAccount[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* storage full or blocked: switching just won't remember */
  }
}

/** Keeps the latest sign-in of the active account (tokens change when they refresh). */
export function rememberAccount(session: Session, shopName?: string | null) {
  const list = savedAccounts();
  const old = list.find((a) => a.userId === session.user.id);
  const entry: SavedAccount = {
    userId: session.user.id,
    email: session.user.email ?? null,
    shopName: shopName ?? old?.shopName ?? null,
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
  };
  write([entry, ...list.filter((a) => a.userId !== session.user.id)]);
}

export function forgetAccount(userId: string) {
  write(savedAccounts().filter((a) => a.userId !== userId));
}

/**
 * "Add another account": keeps the current account saved, then opens the sign-in page
 * with no account active. Supabase's signOut() would end the saved sign-in on the
 * server too (even with scope 'local'), so instead this browser just forgets which
 * account is active and reloads; the saved sign-in stays valid for switching back.
 */
export async function addAnotherAccount(shopName?: string | null) {
  if (!supabase) return;
  const { data } = await supabase.auth.getSession();
  if (data.session) rememberAccount(data.session, shopName);
  await supabase.auth.stopAutoRefresh();
  for (const key of Object.keys(localStorage)) {
    if (/^sb-.+-auth-token(-code-verifier)?$/.test(key)) localStorage.removeItem(key);
  }
  window.location.assign('/signin?add=1');
}

/** Opens a saved account. Returns false if its sign-in has expired (it is then forgotten). */
export async function switchToAccount(userId: string, currentShopName?: string | null): Promise<boolean> {
  if (!supabase) return false;
  const target = savedAccounts().find((a) => a.userId === userId);
  if (!target) return false;
  const { data: current } = await supabase.auth.getSession();
  if (current.session) {
    if (current.session.user.id === userId) return true;
    rememberAccount(current.session, currentShopName);
  }
  const { data, error } = await supabase.auth.setSession({ access_token: target.accessToken, refresh_token: target.refreshToken });
  if (error || !data.session || data.session.user.id !== userId) {
    forgetAccount(userId);
    // Go back to the account that was open before.
    const back = current.session;
    if (back) await supabase.auth.setSession({ access_token: back.access_token, refresh_token: back.refresh_token });
    return false;
  }
  rememberAccount(data.session, target.shopName);
  return true;
}

/** Signs out of the active account and opens the next saved one, if any. */
export async function signOutAndSwitch(): Promise<boolean> {
  if (!supabase) return false;
  const { data } = await supabase.auth.getSession();
  if (data.session) forgetAccount(data.session.user.id);
  // Ends this account's sign-in on this browser only; the other accounts stay signed in.
  await supabase.auth.signOut({ scope: 'local' });
  for (const next of savedAccounts()) {
    if (await switchToAccount(next.userId)) return true;
  }
  return false;
}
