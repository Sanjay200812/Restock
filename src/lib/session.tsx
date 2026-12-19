import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { rememberAccount, savedAccounts, signOutAndSwitch } from './accounts';
import type { Shop } from './types';

interface SessionState {
  loading: boolean;
  session: Session | null;
  /** The signed-in user's shop, worked out from their membership in the database. */
  shop: Shop | null;
  refreshShop: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [loading, setLoading] = useState(true);

  const loadShop = useCallback(async (s: Session | null) => {
    if (!supabase || !s) {
      setShop(null);
      return;
    }
    // RLS only returns the caller's own membership row.
    const { data } = await supabase
      .from('shop_members')
      .select('shops(id, name, area_id)')
      .eq('user_id', s.user.id)
      .maybeSingle();
    const found = ((data as unknown as { shops: Shop } | null)?.shops ?? null) as Shop | null;
    setShop(found);
    // Keep the shop name and fresh sign-in of accounts saved for switching.
    if (savedAccounts().length) rememberAccount(s, found?.name ?? null);
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await loadShop(data.session);
      if (active) setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      // Defer the query so it does not run inside the auth callback.
      setTimeout(() => void loadShop(s), 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadShop]);

  const value: SessionState = {
    loading,
    session,
    shop,
    refreshShop: () => loadShop(session),
    signOut: async () => {
      // With other accounts saved on this browser, the next one opens.
      const switched = await signOutAndSwitch();
      setShop(null);
      if (switched) window.location.assign('/');
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession must be used inside SessionProvider');
  return v;
}
