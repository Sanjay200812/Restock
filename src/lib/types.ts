export type Condition = 'new' | 'like_new' | 'good' | 'used';
export type DealKind = 'order' | 'swap';
export type DealStatus = 'pending' | 'held' | 'picked_up' | 'cancelled';
export type CancelReason = 'declined' | 'cancelled_by_buyer' | 'cancelled_by_seller' | 'expired';

export interface Area {
  id: string;
  name: string;
  /** The English name, so the area search finds "Guntur" in any language. */
  name_en?: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface Category {
  slug: string;
  label: string;
  sort_order: number;
}

export interface Shop {
  id: string;
  name: string;
  area_id: string;
  business_type?: string;
}

export interface ShopContact {
  shop_id: string;
  pickup_address: string;
  phone: string;
}

export const BUSINESS_TYPES: { value: string; label: string }[] = [
  { value: 'cafe_restaurant', label: 'Cafe or restaurant' },
  { value: 'bakery', label: 'Bakery or sweet shop' },
  { value: 'grocery', label: 'Grocery or kirana store' },
  { value: 'packaging_supplier', label: 'Packaging or disposables supplier' },
  { value: 'catering', label: 'Catering or cloud kitchen' },
  { value: 'other', label: 'Other' },
];

export interface Listing {
  id: string;
  shop_id: string;
  area_id: string;
  name: string;
  category: string;
  condition: Condition;
  unit: string;
  price_per_unit: number;
  quantity_on_hand: number;
  quantity_held: number;
  quantity_available: number;
  pickup_window: string;
  notes: string | null;
  status: 'active' | 'archived';
  created_at: string;
  /** When the photo was last set; null = no photo yet. */
  photo_at?: string | null;
  photo_source?: 'upload' | 'generated' | null;
}

export interface StockRequest {
  id: string;
  shop_id: string;
  area_id: string;
  item_name: string;
  category: string;
  quantity: number;
  unit: string;
  needed_by: string;
  status: 'open' | 'closed';
  created_at: string;
}

export interface Deal {
  id: string;
  kind: DealKind;
  status: DealStatus;
  buyer_shop_id: string;
  seller_shop_id: string;
  listing_id: string;
  quantity: number;
  item_name: string;
  unit: string;
  unit_price: number;
  total_price: number;
  pickup_window: string;
  area_id: string;
  offered_listing_id: string | null;
  offered_quantity: number | null;
  offered_item_name: string | null;
  offered_unit: string | null;
  buyer_note: string | null;
  cancel_reason: CancelReason | null;
  created_at: string;
  accepted_at: string | null;
  picked_up_at: string | null;
  cancelled_at: string | null;
  /** Held deals: collect by this time, or the hold is released. */
  collect_by?: string | null;
  /** The buyer asked to collect by this later time; waiting for the seller. */
  more_time_asked?: string | null;
  buyer?: { name: string } | null;
  seller?: { name: string } | null;
}

/** "I can supply this": a seller's offer on a stock request. Holds nothing. */
export interface SupplyOffer {
  id: string;
  request_id: string;
  seller_shop_id: string;
  listing_id: string;
  quantity: number;
  unit_price: number;
  pickup_by: string;
  note: string | null;
  status: 'open' | 'chosen' | 'not_chosen' | 'withdrawn';
  deal_id: string | null;
  created_at: string;
  shops?: { name: string } | null;
  listings?: { name: string; unit: string; price_per_unit: number; quantity_available: number; pickup_window: string; status: string } | null;
}
