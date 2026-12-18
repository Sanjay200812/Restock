-- Restock: core schema
-- Areas, shops, shop memberships, listings, stock requests and deals.
--
-- Inventory model for a listing:
--   quantity_on_hand  = physical units the seller still has for this listing
--   quantity_held     = units reserved for accepted deals waiting for pickup
--   quantity_available = quantity_on_hand - quantity_held (what buyers can order)
-- A pending order holds nothing. Accepting holds units. Pickup removes held units
-- from on-hand (available does not change again). Cancelling a held deal releases
-- the hold once.

create extension if not exists pgcrypto;

-- Lowercase, trim and collapse internal whitespace. Used for item-name matching.
create or replace function public.normalize_text(value text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(regexp_replace(btrim(coalesce(value, '')), '\s+', ' ', 'g'));
$$;

create type public.item_condition as enum ('new', 'like_new', 'good', 'used');
create type public.deal_kind as enum ('order', 'swap');
create type public.deal_status as enum ('pending', 'held', 'picked_up', 'cancelled');
create type public.listing_status as enum ('active', 'archived');
create type public.request_status as enum ('open', 'closed');

create table public.areas (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 2 and 80),
  created_at timestamptz not null default now()
);

create table public.categories (
  slug text primary key check (slug ~ '^[a-z0-9_]+$'),
  label text not null,
  sort_order int not null default 0
);

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  area_id uuid not null references public.areas (id),
  created_at timestamptz not null default now()
);
create unique index shops_name_unique on public.shops (public.normalize_text(name));

-- One shop per signed-in user keeps "which shop am I acting as" unambiguous
-- and means the app never needs a shop switcher.
create table public.shop_members (
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (shop_id, user_id),
  unique (user_id)
);

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  area_id uuid not null references public.areas (id),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  name_normalized text generated always as (public.normalize_text(name)) stored,
  category text not null references public.categories (slug),
  condition public.item_condition not null,
  unit text not null check (char_length(btrim(unit)) between 1 and 30),
  unit_normalized text generated always as (public.normalize_text(unit)) stored,
  price_per_unit numeric(12, 2) not null check (price_per_unit >= 0 and price_per_unit <= 10000000),
  quantity_on_hand integer not null check (quantity_on_hand >= 0 and quantity_on_hand <= 1000000),
  quantity_held integer not null default 0 check (quantity_held >= 0),
  quantity_available integer generated always as (quantity_on_hand - quantity_held) stored,
  pickup_window text not null check (char_length(btrim(pickup_window)) between 2 and 120),
  notes text check (notes is null or char_length(notes) <= 500),
  status public.listing_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Last line of defence against overselling: holds can never exceed stock.
  constraint listings_held_within_stock check (quantity_held <= quantity_on_hand)
);
create index listings_area_shop_idx on public.listings (area_id, shop_id) where status = 'active';
create index listings_match_idx on public.listings (area_id, category, name_normalized, unit_normalized) where status = 'active';

create table public.stock_requests (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  area_id uuid not null references public.areas (id),
  item_name text not null check (char_length(btrim(item_name)) between 2 and 120),
  name_normalized text generated always as (public.normalize_text(item_name)) stored,
  category text not null references public.categories (slug),
  quantity integer not null check (quantity > 0 and quantity <= 1000000),
  unit text not null check (char_length(btrim(unit)) between 1 and 30),
  unit_normalized text generated always as (public.normalize_text(unit)) stored,
  needed_by timestamptz not null,
  status public.request_status not null default 'open',
  created_at timestamptz not null default now()
);
create index stock_requests_shop_idx on public.stock_requests (shop_id);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  kind public.deal_kind not null,
  status public.deal_status not null default 'pending',
  buyer_shop_id uuid not null references public.shops (id),
  seller_shop_id uuid not null references public.shops (id),
  listing_id uuid not null references public.listings (id),
  quantity integer not null check (quantity > 0),
  -- Snapshots taken from the database when the deal is created.
  item_name text not null,
  unit text not null,
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  total_price numeric(14, 2) not null check (total_price >= 0),
  pickup_window text not null,
  area_id uuid not null references public.areas (id),
  -- Swap side: what the buyer offers from their own listing instead of paying.
  offered_listing_id uuid references public.listings (id),
  offered_quantity integer check (offered_quantity is null or offered_quantity > 0),
  offered_item_name text,
  offered_unit text,
  buyer_note text check (buyer_note is null or char_length(buyer_note) <= 300),
  cancelled_by_shop_id uuid references public.shops (id),
  cancel_reason text check (cancel_reason is null or cancel_reason in ('declined', 'cancelled_by_buyer', 'cancelled_by_seller')),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  picked_up_at timestamptz,
  cancelled_at timestamptz,
  constraint deals_not_self check (buyer_shop_id <> seller_shop_id),
  constraint deals_swap_shape check (
    (kind = 'order' and offered_listing_id is null and offered_quantity is null)
    or (kind = 'swap' and offered_listing_id is not null and offered_quantity is not null and total_price = 0)
  )
);
create index deals_buyer_idx on public.deals (buyer_shop_id, status);
create index deals_seller_idx on public.deals (seller_shop_id, status);
create index deals_listing_idx on public.deals (listing_id) where status in ('pending', 'held');
create index deals_offered_listing_idx on public.deals (offered_listing_id) where status in ('pending', 'held');
