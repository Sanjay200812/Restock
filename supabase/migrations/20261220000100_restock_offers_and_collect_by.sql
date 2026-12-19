-- Restock: shortage requests turn into pickups.
--
-- A. "I can supply this": a nearby seller offers one of their listings on an
--    open stock request (quantity, price, pickup time). Sending an offer holds
--    nothing. The buyer compares offers and chooses one; that creates ONE normal
--    order (status pending) through the usual order flow, after rechecking the
--    price, the stock and the deadline. The request then closes.
--
-- B. "Collect by": an accepted (held) deal gets a collect-by time. The buyer can
--    ask for more time and the seller can agree (or extend on their own). If the
--    time passes, the hold is released exactly once and the deal is cancelled as
--    "expired". Pickup, cancel and expiry all lock the deal row and check its
--    status first, so stock is never removed or released twice.

-- ---------------------------------------------------------------- A. offers

create table public.supply_offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.stock_requests (id) on delete cascade,
  seller_shop_id uuid not null references public.shops (id) on delete cascade,
  listing_id uuid not null references public.listings (id),
  quantity integer not null check (quantity > 0 and quantity <= 1000000),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  pickup_by timestamptz not null,
  note text check (note is null or char_length(note) <= 200),
  status text not null default 'open' check (status in ('open', 'chosen', 'not_chosen', 'withdrawn')),
  deal_id uuid references public.deals (id),
  created_at timestamptz not null default now()
);
-- One open offer per seller per request.
create unique index supply_offers_one_open on public.supply_offers (request_id, seller_shop_id) where status = 'open';
create index supply_offers_request_idx on public.supply_offers (request_id);
create index supply_offers_seller_idx on public.supply_offers (seller_shop_id);

alter table public.supply_offers enable row level security;
revoke all on public.supply_offers from anon, authenticated;
grant select on public.supply_offers to authenticated;

-- Only the shop that asked and the shop that offered can see an offer.
create policy "offer parties only" on public.supply_offers
  for select to authenticated
  using (
    seller_shop_id = public.current_shop_id()
    or exists (select 1 from public.stock_requests r where r.id = request_id and r.shop_id = public.current_shop_id())
  );

-- Seller: offer one of your own listings on someone else's open request.
create or replace function public.offer_to_supply(
  p_request_id uuid,
  p_listing_id uuid,
  p_quantity integer,
  p_unit_price numeric,
  p_pickup_by timestamptz,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_req public.stock_requests;
  v_listing public.listings;
  v_id uuid;
begin
  perform public._check_quantity(p_quantity, 'Quantity you offer');
  select * into v_req from public.stock_requests where id = p_request_id;
  if not found or v_req.status <> 'open' then
    raise exception 'This request is closed.' using errcode = 'P0001';
  end if;
  if v_req.shop_id = v_shop then
    raise exception 'This is your own request.' using errcode = '42501';
  end if;
  if v_req.needed_by <= now() then
    raise exception 'This request''s needed-by time has passed.' using errcode = 'P0001';
  end if;

  select * into v_listing from public.listings where id = p_listing_id;
  if not found or v_listing.shop_id <> v_shop or v_listing.status <> 'active' then
    raise exception 'Offer one of your own listed items.' using errcode = '42501';
  end if;
  if v_listing.area_id <> v_req.area_id then
    raise exception 'Your item is listed in another area than this request.' using errcode = 'P0001';
  end if;
  -- Same unit only: 8 pieces are not 8 packs.
  if v_listing.unit_normalized <> v_req.unit_normalized then
    raise exception 'Your item is sold by %, but this request is for %.', v_listing.unit, v_req.unit using errcode = 'P0001';
  end if;
  if p_quantity > v_req.quantity then
    raise exception 'They asked for % %. Offer that much or less.', v_req.quantity, v_req.unit using errcode = 'P0001';
  end if;
  if p_quantity > v_listing.quantity_available then
    raise exception 'You have only % % available.', v_listing.quantity_available, v_listing.unit using errcode = 'P0001';
  end if;
  if p_unit_price is null or p_unit_price < 0 or p_unit_price > v_listing.price_per_unit then
    raise exception 'Offer your listed price (%) or less.', v_listing.price_per_unit using errcode = '22023';
  end if;
  if p_pickup_by is null or p_pickup_by <= now() then
    raise exception 'Choose a pickup time in the future.' using errcode = '22023';
  end if;
  if p_pickup_by > v_req.needed_by then
    raise exception 'The pickup time must be before they need it.' using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 200 then
    raise exception 'Note must be 200 characters or fewer.' using errcode = '22023';
  end if;

  begin
    insert into public.supply_offers (request_id, seller_shop_id, listing_id, quantity, unit_price, pickup_by, note)
    values (v_req.id, v_shop, v_listing.id, p_quantity, round(p_unit_price, 2), p_pickup_by, nullif(btrim(coalesce(p_note, '')), ''))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'You already sent an offer for this request. Withdraw it to send a new one.' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

create or replace function public.withdraw_supply_offer(p_offer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
begin
  update public.supply_offers set status = 'withdrawn'
   where id = p_offer_id and seller_shop_id = v_shop and status = 'open';
  if not found then
    raise exception 'This offer is no longer open.' using errcode = 'P0001';
  end if;
end;
$$;

-- Buyer: choose one offer. p_unit_price is the price the buyer was shown; if the
-- price is different now, nothing is created and the buyer sees the new price.
create or replace function public.choose_supply_offer(p_offer_id uuid, p_unit_price numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_request_id uuid;
  v_req public.stock_requests;
  v_offer public.supply_offers;
  v_listing public.listings;
  v_price numeric(12, 2);
  v_deal uuid;
begin
  select request_id into v_request_id from public.supply_offers where id = p_offer_id;
  if not found then
    raise exception 'Offer not found.' using errcode = '42501';
  end if;
  -- Lock the request first: two clicks (or two offers chosen at once) queue here.
  select * into v_req from public.stock_requests where id = v_request_id for update;
  if v_req.shop_id <> v_shop then
    raise exception 'Offer not found.' using errcode = '42501';
  end if;
  select * into v_offer from public.supply_offers where id = p_offer_id for update;
  if v_offer.status = 'chosen' then
    raise exception 'You already chose this offer. See it in My Deals.' using errcode = 'P0001';
  end if;
  if v_offer.status <> 'open' then
    raise exception 'This offer is no longer open.' using errcode = 'P0001';
  end if;
  if v_req.status <> 'open' then
    raise exception 'This request is already closed.' using errcode = 'P0001';
  end if;
  if v_offer.pickup_by <= now() or v_offer.pickup_by > v_req.needed_by then
    raise exception 'This offer''s pickup time no longer fits. Ask for a new offer.' using errcode = 'P0001';
  end if;

  select * into v_listing from public.listings where id = v_offer.listing_id for update;
  if not found or v_listing.status <> 'active' or v_listing.shop_id <> v_offer.seller_shop_id then
    raise exception 'The seller no longer lists this item.' using errcode = 'P0001';
  end if;
  if v_listing.quantity_available < v_offer.quantity then
    raise exception 'Only % % left now. Ask the seller for a new offer.', v_listing.quantity_available, v_listing.unit using errcode = 'P0001';
  end if;
  -- Never more than the listing costs today.
  v_price := least(v_offer.unit_price, v_listing.price_per_unit);
  if p_unit_price is null or round(p_unit_price, 2) <> v_price then
    raise exception 'The price is now % per %. Check the offer again.', v_price, v_listing.unit using errcode = 'P0001';
  end if;

  -- No note is added: notes are shown as typed, and a text written here would not be
  -- in the reader's language.
  insert into public.deals (kind, buyer_shop_id, seller_shop_id, listing_id, quantity, item_name, unit,
                            unit_price, total_price, pickup_window, area_id)
  values ('order', v_shop, v_listing.shop_id, v_listing.id, v_offer.quantity, v_listing.name, v_listing.unit,
          v_price, v_price * v_offer.quantity, v_listing.pickup_window, v_listing.area_id)
  returning id into v_deal;

  update public.supply_offers set status = 'chosen', deal_id = v_deal where id = v_offer.id;
  update public.supply_offers set status = 'not_chosen' where request_id = v_req.id and status = 'open';
  update public.stock_requests set status = 'closed' where id = v_req.id;
  return v_deal;
end;
$$;

-- ---------------------------------------------------------------- B. collect by

alter table public.deals
  add column collect_by timestamptz,
  add column more_time_asked timestamptz;

alter table public.deals drop constraint if exists deals_cancel_reason_check;
alter table public.deals add constraint deals_cancel_reason_check
  check (cancel_reason is null or cancel_reason in ('declined', 'cancelled_by_buyer', 'cancelled_by_seller', 'expired'));

-- When a deal is accepted (held), it gets a collect-by time: 24 hours unless set.
create or replace function public._set_collect_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'held' and old.status is distinct from 'held' and new.collect_by is null then
    new.collect_by := now() + interval '24 hours';
  end if;
  return new;
end;
$$;
revoke execute on function public._set_collect_by() from public, anon, authenticated;

create trigger deals_set_collect_by
  before update of status on public.deals
  for each row execute function public._set_collect_by();

-- Deals held before this change get 24 hours from now.
update public.deals set collect_by = now() + interval '24 hours' where status = 'held' and collect_by is null;

-- Buyer: ask the seller for more time.
create or replace function public.ask_more_time(p_deal_id uuid, p_until timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_deal public.deals;
begin
  select * into v_deal from public.deals where id = p_deal_id for update;
  if not found or (v_deal.seller_shop_id <> v_shop and v_deal.buyer_shop_id <> v_shop) then
    raise exception 'Deal not found.' using errcode = '42501';
  end if;
  if v_deal.buyer_shop_id <> v_shop then
    raise exception 'Only the buyer can ask for more time.' using errcode = '42501';
  end if;
  if v_deal.status <> 'held' then
    raise exception 'Only deals held for pickup can get more time.' using errcode = 'P0001';
  end if;
  if p_until is null or p_until <= coalesce(v_deal.collect_by, now()) or p_until > now() + interval '7 days' then
    raise exception 'Choose a time after the current collect-by time and within 7 days.' using errcode = '22023';
  end if;
  update public.deals set more_time_asked = p_until where id = p_deal_id;
end;
$$;

-- Seller: agree to a new collect-by time (the buyer's ask, or one agreed by phone).
create or replace function public.extend_collect_by(p_deal_id uuid, p_until timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_deal public.deals;
begin
  select * into v_deal from public.deals where id = p_deal_id for update;
  if not found or (v_deal.seller_shop_id <> v_shop and v_deal.buyer_shop_id <> v_shop) then
    raise exception 'Deal not found.' using errcode = '42501';
  end if;
  if v_deal.seller_shop_id <> v_shop then
    raise exception 'Only the seller can change the collect-by time.' using errcode = '42501';
  end if;
  if v_deal.status <> 'held' then
    raise exception 'Only deals held for pickup can get more time.' using errcode = 'P0001';
  end if;
  if p_until is null or p_until <= now() or p_until > now() + interval '7 days' then
    raise exception 'Choose a time in the next 7 days.' using errcode = '22023';
  end if;
  update public.deals set collect_by = p_until, more_time_asked = null where id = p_deal_id;
end;
$$;

-- Release every hold whose collect-by time has passed. Safe to call any time,
-- by anyone signed in, as often as you like: each deal is locked and its status
-- checked, so a hold is released once, and never after pickup or cancel.
create or replace function public.expire_overdue_holds()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deal public.deals;
  v_count integer := 0;
begin
  for v_deal in
    select * from public.deals
     where status = 'held' and collect_by is not null and collect_by < now()
     order by id
     for update skip locked
  loop
    perform 1 from public.listings
      where id in (v_deal.listing_id, v_deal.offered_listing_id)
      order by id for update;
    update public.listings set quantity_held = quantity_held - v_deal.quantity, updated_at = now()
     where id = v_deal.listing_id;
    if v_deal.kind = 'swap' then
      update public.listings set quantity_held = quantity_held - v_deal.offered_quantity, updated_at = now()
       where id = v_deal.offered_listing_id;
    end if;
    update public.deals
       set status = 'cancelled', cancel_reason = 'expired', cancelled_at = now(), cancelled_by_shop_id = null
     where id = v_deal.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------- privileges

revoke execute on function
  public.offer_to_supply(uuid, uuid, integer, numeric, timestamptz, text),
  public.withdraw_supply_offer(uuid),
  public.choose_supply_offer(uuid, numeric),
  public.ask_more_time(uuid, timestamptz),
  public.extend_collect_by(uuid, timestamptz),
  public.expire_overdue_holds()
from public, anon;

grant execute on function
  public.offer_to_supply(uuid, uuid, integer, numeric, timestamptz, text),
  public.withdraw_supply_offer(uuid),
  public.choose_supply_offer(uuid, numeric),
  public.ask_more_time(uuid, timestamptz),
  public.extend_collect_by(uuid, timestamptz),
  public.expire_overdue_holds()
to authenticated;
