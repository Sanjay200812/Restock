import { t } from './i18n';
import { db } from './supabase';
import type { Area, Category, Condition, Deal, Listing, Shop, ShopContact, StockRequest, SupplyOffer } from './types';

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export async function getAreas(): Promise<Area[]> {
  const rows: Area[] = unwrap(await db().from('areas').select('id, name, latitude, longitude').order('name'));
  return rows.map((a) => ({ ...a, name_en: a.name, name: t(a.name) }));
}

export async function getCategories(): Promise<Category[]> {
  const rows: Category[] = unwrap(await db().from('categories').select('slug, label, sort_order').order('sort_order'));
  return rows.map((c) => ({ ...c, label: t(c.label) }));
}

export async function getShops(): Promise<Shop[]> {
  return unwrap(await db().from('shops').select('id, name, area_id').order('name'));
}

export async function getShop(id: string): Promise<Shop | null> {
  return unwrap(await db().from('shops').select('id, name, area_id, business_type').eq('id', id).maybeSingle());
}

export interface StoreItem {
  shop_id: string;
  name: string;
  category: string;
  price_per_unit: number;
  unit: string;
  id: string;
  photo_at: string | null;
}

export interface StoreSummary {
  shop: Shop;
  itemCount: number;
  /** A few item names, for the store card. */
  preview: string[];
  /** Everything the store has in stock in this area (for search and category filters). */
  items: StoreItem[];
  /** Open "wanted" requests; null when signed out (only signed-in shops can see them). */
  wantCount: number | null;
}

/** Every store in an area, with how much stock it has listed there and what it wants. */
export async function getStoresInArea(areaId: string, signedIn: boolean): Promise<StoreSummary[]> {
  const [shops, items, wants] = await Promise.all([
    db().from('shops').select('id, name, area_id, business_type').eq('area_id', areaId).order('name'),
    db()
      .from('listings')
      .select('id, shop_id, name, category, price_per_unit, unit, photo_at')
      .eq('area_id', areaId)
      .eq('status', 'active')
      .gt('quantity_available', 0)
      .order('name'),
    signedIn
      ? db().from('stock_requests').select('shop_id').eq('area_id', areaId).eq('status', 'open')
      : Promise.resolve({ data: null, error: null }),
  ]);
  const shopRows = unwrap(shops) as Shop[];
  const itemRows = (unwrap(items) as StoreItem[]).map((i) => ({ ...i, price_per_unit: Number(i.price_per_unit) }));
  const wantRows = (wants.data ?? null) as { shop_id: string }[] | null;
  return shopRows
    .map((shop) => {
      const mine = itemRows.filter((i) => i.shop_id === shop.id);
      return {
        shop,
        itemCount: mine.length,
        preview: mine.slice(0, 3).map((i) => i.name),
        items: mine,
        wantCount: wantRows ? wantRows.filter((w) => w.shop_id === shop.id).length : null,
      };
    })
    .sort((a, b) => b.itemCount - a.itemCount || a.shop.name.localeCompare(b.shop.name));
}

/** What a shop is looking for (open requests). Signed-in shops only, by Row Level Security. */
export async function getShopWants(shopId: string): Promise<StockRequest[]> {
  return unwrap(
    await db().from('stock_requests').select('*').eq('shop_id', shopId).eq('status', 'open').order('needed_by'),
  );
}

/** Shops that have at least one active listing with stock in this area. */
export async function getShopsInArea(areaId: string): Promise<{ shop: Shop; itemCount: number }[]> {
  const rows = unwrap(
    await db()
      .from('listings')
      .select('shop_id, shops!inner(id, name, area_id)')
      .eq('area_id', areaId)
      .eq('status', 'active')
      .gt('quantity_available', 0),
  ) as unknown as { shop_id: string; shops: Shop }[];
  const byShop = new Map<string, { shop: Shop; itemCount: number }>();
  for (const r of rows) {
    const entry = byShop.get(r.shop_id) ?? { shop: r.shops, itemCount: 0 };
    entry.itemCount += 1;
    byShop.set(r.shop_id, entry);
  }
  return [...byShop.values()].sort((a, b) => a.shop.name.localeCompare(b.shop.name));
}

/** One shop's active stock in one area only. */
export async function getShopInventory(shopId: string, areaId: string): Promise<Listing[]> {
  return unwrap(
    await db()
      .from('listings')
      .select('*')
      .eq('shop_id', shopId)
      .eq('area_id', areaId)
      .eq('status', 'active')
      .order('name'),
  );
}

export async function getMyListings(shopId: string): Promise<Listing[]> {
  return unwrap(
    await db().from('listings').select('*').eq('shop_id', shopId).eq('status', 'active').order('created_at', { ascending: false }),
  );
}

export interface ListingInput {
  name: string;
  category: string;
  condition: Condition;
  areaId: string;
  quantity: number;
  unit: string;
  price: number;
  pickupWindow: string;
  notes: string;
}

function listingArgs(i: ListingInput) {
  return {
    p_name: i.name,
    p_category: i.category,
    p_condition: i.condition,
    p_area_id: i.areaId,
    p_quantity: i.quantity,
    p_unit: i.unit,
    p_price: i.price,
    p_pickup_window: i.pickupWindow,
    p_notes: i.notes || null,
  };
}

export async function createListing(input: ListingInput): Promise<string> {
  return unwrap(await db().rpc('create_listing', listingArgs(input)));
}

export async function updateListing(id: string, input: ListingInput): Promise<void> {
  unwrap(await db().rpc('update_listing', { p_listing_id: id, ...listingArgs(input) }));
}

export async function archiveListing(id: string): Promise<void> {
  unwrap(await db().rpc('archive_listing', { p_listing_id: id }));
}

/**
 * Does an account already use this email or mobile number, and how does it sign in?
 *   email → 'none' | 'password' | 'google' | 'mobile' | 'invalid'
 *   phone → 'none' | 'verified' (SMS sign-in works) | 'unverified' | 'invalid'
 * Returns null if the lookup itself failed (for example, offline), so callers can fall back.
 */
export type AccountStatus = 'none' | 'password' | 'google' | 'mobile' | 'verified' | 'unverified' | 'invalid';
export async function accountStatus(q: { email?: string; phone?: string }): Promise<AccountStatus | null> {
  const { data, error } = await db().rpc('account_status', { p_email: q.email ?? null, p_phone: q.phone ?? null });
  if (error) return null;
  return data as AccountStatus;
}

/** Your own profile (Row Level Security only returns yours). */
export async function getMyProfile(): Promise<{ full_name: string; phone: string; email: string | null } | null> {
  return unwrap(await db().from('profiles').select('full_name, phone, email').maybeSingle());
}

export interface SignupInput {
  fullName: string;
  phone: string;
  email: string;
  shopName: string;
  businessType: string;
  areaId: string;
  pickupAddress: string;
  shopPhone: string;
  gstin: string;
  acceptTerms: boolean;
}

/** Saves the profile, shop, pickup contact and membership in one database transaction. */
export async function completeSignup(i: SignupInput): Promise<string> {
  return unwrap(
    await db().rpc('complete_signup', {
      p_full_name: i.fullName,
      p_phone: i.phone,
      p_email: i.email,
      p_shop_name: i.shopName,
      p_business_type: i.businessType,
      p_area_id: i.areaId,
      p_pickup_address: i.pickupAddress,
      p_shop_phone: i.shopPhone,
      p_gstin: i.gstin,
      p_accept_terms: i.acceptTerms,
    }),
  );
}

/**
 * Pickup contacts for the given shops. Row Level Security only returns your own
 * shop's contact and those of shops you have a waiting or held deal with.
 */
export async function getContacts(shopIds: string[]): Promise<Record<string, ShopContact>> {
  if (shopIds.length === 0) return {};
  const rows = unwrap(
    await db().from('shop_contacts').select('shop_id, pickup_address, phone').in('shop_id', shopIds),
  ) as ShopContact[];
  return Object.fromEntries(rows.map((r) => [r.shop_id, r]));
}

export type DealEvent = 'placed' | 'accepted' | 'declined' | 'cancelled' | 'picked_up';

/**
 * Asks the server to email the buyer and seller about a deal. Fire and forget:
 * an email that cannot be sent never blocks or undoes the deal itself.
 */
export function notifyDeal(dealId: string, event: DealEvent): void {
  void (async () => {
    try {
      const { data } = await db().auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      await fetch('/api/deal-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ dealId, event }),
        keepalive: true,
      });
    } catch {
      /* email is a courtesy; the deal is already saved */
    }
  })();
}

export async function placeOrder(listingId: string, quantity: number, note: string): Promise<string> {
  const id: string = unwrap(await db().rpc('place_order', { p_listing_id: listingId, p_quantity: quantity, p_note: note || null }));
  notifyDeal(id, 'placed');
  return id;
}

export async function offerSwap(
  listingId: string,
  quantity: number,
  offeredListingId: string,
  offeredQuantity: number,
  note: string,
): Promise<string> {
  const id: string = unwrap(
    await db().rpc('offer_swap', {
      p_listing_id: listingId,
      p_quantity: quantity,
      p_offered_listing_id: offeredListingId,
      p_offered_quantity: offeredQuantity,
      p_note: note || null,
    }),
  );
  notifyDeal(id, 'placed');
  return id;
}

const dealSelect =
  '*, buyer:shops!deals_buyer_shop_id_fkey(name), seller:shops!deals_seller_shop_id_fkey(name)';

/** Row Level Security returns only deals where the signed-in user's shop is buyer or seller. */
export async function getMyDeals(): Promise<Deal[]> {
  return unwrap(await db().from('deals').select(dealSelect).order('created_at', { ascending: false }));
}

export type DealAction = 'accept_deal' | 'decline_deal' | 'cancel_deal' | 'mark_picked_up';

const EVENT_FOR: Record<Exclude<DealAction, 'mark_picked_up'>, DealEvent> = {
  accept_deal: 'accepted',
  decline_deal: 'declined',
  cancel_deal: 'cancelled',
};

export async function dealAction(action: Exclude<DealAction, 'mark_picked_up'>, dealId: string): Promise<void> {
  unwrap(await db().rpc(action, { p_deal_id: dealId }));
  notifyDeal(dealId, EVENT_FOR[action]);
}

/** Seller finishes a held deal with the buyer's 4-digit pickup code. */
export async function markPickedUp(dealId: string, code: string): Promise<void> {
  unwrap(await db().rpc('mark_picked_up', { p_deal_id: dealId, p_code: code.trim() || null }));
  notifyDeal(dealId, 'picked_up');
}

/** The buyer's pickup code for a held deal (null for the seller or other states). */
export async function getPickupCode(dealId: string): Promise<string | null> {
  return unwrap(await db().rpc('get_pickup_code', { p_deal_id: dealId })) as string | null;
}

export async function getMyRequests(shopId: string): Promise<StockRequest[]> {
  return unwrap(
    await db().from('stock_requests').select('*').eq('shop_id', shopId).eq('status', 'open').order('needed_by'),
  );
}

export async function getOtherOpenRequests(shopId: string): Promise<StockRequest[]> {
  return unwrap(
    await db().from('stock_requests').select('*').neq('shop_id', shopId).eq('status', 'open').order('needed_by').limit(50),
  );
}

export interface RequestInput {
  itemName: string;
  category: string;
  areaId: string;
  quantity: number;
  unit: string;
  neededBy: string; // ISO
}

export async function createRequest(i: RequestInput): Promise<string> {
  return unwrap(
    await db().rpc('create_stock_request', {
      p_item_name: i.itemName,
      p_category: i.category,
      p_area_id: i.areaId,
      p_quantity: i.quantity,
      p_unit: i.unit,
      p_needed_by: i.neededBy,
    }),
  );
}

export async function closeRequest(id: string): Promise<void> {
  unwrap(await db().rpc('close_stock_request', { p_request_id: id }));
}

export async function getMatches(requestId: string): Promise<Listing[]> {
  return unwrap(await db().rpc('matching_listings', { p_request_id: requestId }));
}

// ------------------------------------------------------ saved items and cart

/** A listing with its shop's name, for the cart and saved pages. */
export interface ListingWithShop extends Listing {
  shops: { name: string } | null;
}

async function listingsByIds(ids: string[]): Promise<ListingWithShop[]> {
  if (!ids.length) return [];
  return unwrap(await db().from('listings').select('*, shops(name)').in('id', ids)) as ListingWithShop[];
}

export async function getSavedIds(): Promise<string[]> {
  const rows = unwrap(await db().from('saved_items').select('listing_id').order('created_at', { ascending: false })) as { listing_id: string }[];
  return rows.map((r) => r.listing_id);
}

export async function setSaved(listingId: string, saved: boolean): Promise<void> {
  unwrap(await db().rpc('set_saved', { p_listing_id: listingId, p_saved: saved }));
}

export async function getSavedListings(ids: string[]): Promise<ListingWithShop[]> {
  const rows = await listingsByIds(ids);
  return ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is ListingWithShop => Boolean(r));
}

export interface CartLine {
  listing_id: string;
  quantity: number;
}

export async function getCart(): Promise<CartLine[]> {
  return unwrap(await db().from('cart_items').select('listing_id, quantity').order('updated_at')) as CartLine[];
}

export async function setCartQuantity(listingId: string, quantity: number): Promise<void> {
  unwrap(await db().rpc('set_cart_quantity', { p_listing_id: listingId, p_quantity: quantity }));
}

export async function getCartListings(ids: string[]): Promise<ListingWithShop[]> {
  return listingsByIds(ids);
}

// ----------------------------------------------------------------- account

export interface MyAccount {
  profile: { full_name: string; phone: string; email: string | null } | null;
  shop: { id: string; name: string; business_type: string; area_id: string } | null;
  contact: { pickup_address: string; phone: string; gstin: string | null } | null;
}

export async function getMyAccount(shopId: string | null): Promise<MyAccount> {
  const [profile, shop, contact] = await Promise.all([
    db().from('profiles').select('full_name, phone, email').maybeSingle(),
    shopId ? db().from('shops').select('id, name, business_type, area_id').eq('id', shopId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    shopId
      ? db().from('shop_contacts').select('pickup_address, phone, gstin').eq('shop_id', shopId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  return {
    profile: unwrap(profile) as MyAccount['profile'],
    shop: (shop.data ?? null) as MyAccount['shop'],
    contact: (contact.data ?? null) as MyAccount['contact'],
  };
}

export interface AccountUpdate {
  fullName: string;
  shopName: string;
  businessType: string;
  pickupAddress: string;
  shopPhone: string;
  gstin: string;
}

export async function updateMyAccount(u: AccountUpdate): Promise<void> {
  unwrap(
    await db().rpc('update_my_account', {
      p_full_name: u.fullName,
      p_shop_name: u.shopName,
      p_business_type: u.businessType,
      p_pickup_address: u.pickupAddress,
      p_shop_phone: u.shopPhone,
      p_gstin: u.gstin,
    }),
  );
}

// -------------------------------------------------------------- contact us

export type SupportTopic = 'order' | 'account' | 'listing' | 'feedback' | 'other';

export async function sendSupportMessage(m: { name: string; email: string; phone: string; topic: SupportTopic; message: string }): Promise<void> {
  unwrap(
    await db().rpc('send_support_message', {
      p_name: m.name,
      p_email: m.email,
      p_phone: m.phone,
      p_topic: m.topic,
      p_message: m.message,
    }),
  );
}

// ---------------------------------------------------------------- supply offers

const OFFER_FIELDS = '*, shops(name), listings(name, unit, price_per_unit, quantity_available, pickup_window, status)';

/** Offers other shops sent on my requests (open ones first). */
export async function getOffersOnMyRequests(requestIds: string[]): Promise<SupplyOffer[]> {
  if (!requestIds.length) return [];
  return unwrap(await db().from('supply_offers').select(OFFER_FIELDS).in('request_id', requestIds).eq('status', 'open').order('unit_price'));
}

/** Offers my shop sent that are still open. */
export async function getMyOpenOffers(shopId: string): Promise<SupplyOffer[]> {
  return unwrap(await db().from('supply_offers').select(OFFER_FIELDS).eq('seller_shop_id', shopId).eq('status', 'open'));
}

export interface OfferInput {
  requestId: string;
  listingId: string;
  quantity: number;
  unitPrice: number;
  pickupBy: string; // ISO
  note: string;
}

export async function offerToSupply(i: OfferInput): Promise<string> {
  return unwrap(
    await db().rpc('offer_to_supply', {
      p_request_id: i.requestId,
      p_listing_id: i.listingId,
      p_quantity: i.quantity,
      p_unit_price: i.unitPrice,
      p_pickup_by: i.pickupBy,
      p_note: i.note || null,
    }),
  ) as string;
}

export async function withdrawOffer(offerId: string): Promise<void> {
  unwrap(await db().rpc('withdraw_supply_offer', { p_offer_id: offerId }));
}

/** Choose an offer: creates one order (waiting for the seller). Fails if the price, stock or time changed. */
export async function chooseOffer(offerId: string, unitPrice: number): Promise<string> {
  const id = unwrap(await db().rpc('choose_supply_offer', { p_offer_id: offerId, p_unit_price: unitPrice })) as string;
  notifyDeal(id, 'placed');
  return id;
}

/** The listing as it is right now, to recheck an offer or a repeat order. Null if no longer listed. */
export async function getListingNow(listingId: string): Promise<Listing | null> {
  const { data, error } = await db().from('listings').select('*').eq('id', listingId).eq('status', 'active').maybeSingle();
  if (error) throw error;
  return (data as Listing | null) ?? null;
}

// ---------------------------------------------------------------- collect by

/** Release holds whose collect-by time has passed (each one once). Safe to call often. */
export async function expireOverdueHolds(): Promise<number> {
  const { data, error } = await db().rpc('expire_overdue_holds');
  return error ? 0 : Number(data ?? 0);
}

export async function askMoreTime(dealId: string, until: string): Promise<void> {
  unwrap(await db().rpc('ask_more_time', { p_deal_id: dealId, p_until: until }));
}

export async function extendCollectBy(dealId: string, until: string): Promise<void> {
  unwrap(await db().rpc('extend_collect_by', { p_deal_id: dealId, p_until: until }));
}

// ---------------------------------------------------------------- relist

/** My removed listings, newest first, to copy into a new draft. */
export async function getMyPastListings(shopId: string): Promise<Listing[]> {
  return unwrap(
    await db().from('listings').select('*').eq('shop_id', shopId).eq('status', 'archived').order('updated_at', { ascending: false }).limit(20),
  );
}
