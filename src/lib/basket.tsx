import { t } from './i18n';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { getCart, getSavedIds, setCartQuantity, setSaved, type CartLine } from './api';
import { friendlyError } from './format';
import { useSession } from './session';
import { useToast } from '../components/Toast';

interface BasketState {
  /** Listing ids the signed-in person saved, newest first. */
  saved: string[];
  cart: CartLine[];
  cartCount: number;
  isSaved: (listingId: string) => boolean;
  inCart: (listingId: string) => number;
  toggleSaved: (listingId: string, name: string) => Promise<void>;
  /** Adds to what is already in the cart. */
  addToCart: (listingId: string, name: string, quantity: number) => Promise<boolean>;
  setQuantity: (listingId: string, quantity: number) => Promise<boolean>;
  reload: () => Promise<void>;
}

const Ctx = createContext<BasketState | null>(null);

/** Saved items and the cart, kept in the database for the signed-in person. */
export function BasketProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const toast = useToast();
  const [saved, setSavedIds] = useState<string[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const userId = session?.user.id ?? null;

  const reload = useCallback(async () => {
    if (!userId) {
      setSavedIds([]);
      setCart([]);
      return;
    }
    try {
      const [s, c] = await Promise.all([getSavedIds(), getCart()]);
      setSavedIds(s);
      setCart(c);
    } catch {
      /* the pages show their own errors */
    }
  }, [userId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const toggleSaved = async (listingId: string, name: string) => {
    if (!userId) {
      toast({ kind: 'error', text: 'Sign in to save items.', link: { to: '/signin', label: 'Sign in' } });
      return;
    }
    const now = !saved.includes(listingId);
    setSavedIds((s) => (now ? [listingId, ...s] : s.filter((x) => x !== listingId)));
    try {
      await setSaved(listingId, now);
      toast(now ? { kind: 'ok', text: `Saved ${name}`, link: { to: '/saved', label: 'View saved' } } : { kind: 'ok', text: `Removed ${name} from saved` });
    } catch (e) {
      setSavedIds((s) => (now ? s.filter((x) => x !== listingId) : [listingId, ...s]));
      toast({ kind: 'error', text: friendlyError(e) });
    }
  };

  const setQuantity = async (listingId: string, quantity: number) => {
    try {
      await setCartQuantity(listingId, quantity);
      setCart((c) => {
        const rest = c.filter((l) => l.listing_id !== listingId);
        return quantity > 0 ? [...rest, { listing_id: listingId, quantity }] : rest;
      });
      return true;
    } catch (e) {
      toast({ kind: 'error', text: friendlyError(e) });
      return false;
    }
  };

  const addToCart = async (listingId: string, name: string, quantity: number) => {
    if (!userId) {
      toast({ kind: 'error', text: 'Sign in to add items to your cart.', link: { to: '/signin', label: 'Sign in' } });
      return false;
    }
    const have = cart.find((l) => l.listing_id === listingId)?.quantity ?? 0;
    const ok = await setQuantity(listingId, have + quantity);
    if (ok) toast({ kind: 'ok', text: t('Added {name} to your cart', { name }), link: { to: '/cart', label: 'View cart' } });
    return ok;
  };

  const value: BasketState = {
    saved,
    cart,
    cartCount: cart.length,
    isSaved: (id) => saved.includes(id),
    inCart: (id) => cart.find((l) => l.listing_id === id)?.quantity ?? 0,
    toggleSaved,
    addToCart,
    setQuantity,
    reload,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useBasket(): BasketState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useBasket must be used inside BasketProvider');
  return v;
}
