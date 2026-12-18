-- Restock: write functions
-- Every write the app makes goes through one of these functions. Each one:
--   * requires a signed-in user and works out their shop from membership,
--   * validates input (positive whole quantities, prices, ownership, status),
--   * reads prices and stock from the database rather than trusting the browser,
--   * locks the rows it changes so concurrent calls cannot oversell.

-- Internal: the caller's shop or an error.
create or replace function public._require_shop()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;
  v_shop := public.current_shop_id();
  if v_shop is null then
    raise exception 'Set up your shop before doing this.' using errcode = 'P0001';
  end if;
  return v_shop;
end;
$$;

create or replace function public._check_quantity(p_quantity integer, p_label text default 'Quantity')
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception '% must be a whole number greater than 0.', p_label using errcode = '22023';
  end if;
  if p_quantity > 1000000 then
    raise exception '% is too large.', p_label using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------- shops

create or replace function public.create_shop(p_name text, p_area_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_shop uuid;
begin
  if v_user is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;
  if exists (select 1 from public.shop_members where user_id = v_user) then
    raise exception 'You already belong to a shop.' using errcode = 'P0001';
  end if;
  if p_name is null or char_length(btrim(p_name)) < 2 then
    raise exception 'Enter a shop name.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.areas where id = p_area_id) then
    raise exception 'Choose a valid area.' using errcode = '22023';
  end if;
  if exists (select 1 from public.shops where public.normalize_text(name) = public.normalize_text(p_name)) then
    raise exception 'A shop with this name already exists.' using errcode = '23505';
  end if;

  insert into public.shops (name, area_id) values (btrim(p_name), p_area_id) returning id into v_shop;
  insert into public.shop_members (shop_id, user_id, role) values (v_shop, v_user, 'owner');
  return v_shop;
end;
$$;

-- ---------------------------------------------------------------- listings

create or replace function public._check_listing_fields(
  p_name text, p_category text, p_area_id uuid, p_unit text, p_price numeric, p_pickup_window text, p_notes text
)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_name is null or char_length(btrim(p_name)) < 2 or char_length(btrim(p_name)) > 120 then
    raise exception 'Item name must be 2 to 120 characters.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.categories where slug = p_category) then
    raise exception 'Choose a valid category.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.areas where id = p_area_id) then
    raise exception 'Choose a valid area.' using errcode = '22023';
  end if;
  if p_unit is null or char_length(btrim(p_unit)) < 1 or char_length(btrim(p_unit)) > 30 then
    raise exception 'Enter a unit, for example pack or kg.' using errcode = '22023';
  end if;
  if p_price is null or p_price < 0 or p_price > 10000000 or p_price <> round(p_price, 2) then
    raise exception 'Price must be 0 or more with at most 2 decimal places.' using errcode = '22023';
  end if;
  if p_pickup_window is null or char_length(btrim(p_pickup_window)) < 2 or char_length(btrim(p_pickup_window)) > 120 then
    raise exception 'Enter a pickup window, for example "Mon–Sat, 10am–6pm".' using errcode = '22023';
  end if;
  if p_notes is not null and char_length(p_notes) > 500 then
    raise exception 'Notes must be 500 characters or fewer.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.create_listing(
  p_name text,
  p_category text,
  p_condition public.item_condition,
  p_area_id uuid,
  p_quantity integer,
  p_unit text,
  p_price numeric,
  p_pickup_window text,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_id uuid;
begin
  perform public._check_listing_fields(p_name, p_category, p_area_id, p_unit, p_price, p_pickup_window, p_notes);
  perform public._check_quantity(p_quantity);
  if p_condition is null then
    raise exception 'Choose a condition.' using errcode = '22023';
  end if;

  insert into public.listings (shop_id, area_id, name, category, condition, unit, price_per_unit,
                               quantity_on_hand, pickup_window, notes)
  values (v_shop, p_area_id, btrim(p_name), p_category, p_condition, btrim(p_unit), p_price,
          p_quantity, btrim(p_pickup_window), nullif(btrim(coalesce(p_notes, '')), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- p_quantity is the total the shop still has on hand, including anything
-- already held for pickup. It can never go below what is held.
create or replace function public.update_listing(
  p_listing_id uuid,
  p_name text,
  p_category text,
  p_condition public.item_condition,
  p_area_id uuid,
  p_quantity integer,
  p_unit text,
  p_price numeric,
  p_pickup_window text,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_listing public.listings;
  v_open_deals boolean;
begin
  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found or v_listing.shop_id <> v_shop then
    raise exception 'Listing not found in your shop.' using errcode = '42501';
  end if;
  if v_listing.status <> 'active' then
    raise exception 'This listing is archived.' using errcode = 'P0001';
  end if;
  perform public._check_listing_fields(p_name, p_category, p_area_id, p_unit, p_price, p_pickup_window, p_notes);
  if p_quantity is null or p_quantity < 0 or p_quantity > 1000000 then
    raise exception 'Quantity on hand must be a whole number, 0 or more.' using errcode = '22023';
  end if;
  if p_quantity < v_listing.quantity_held then
    raise exception 'You have % % held for pickup. Quantity on hand cannot go below that.',
      v_listing.quantity_held, v_listing.unit using errcode = 'P0001';
  end if;

  select exists (
    select 1 from public.deals d
    where (d.listing_id = p_listing_id or d.offered_listing_id = p_listing_id)
      and d.status in ('pending', 'held')
  ) into v_open_deals;
  if v_open_deals and public.normalize_text(p_unit) <> v_listing.unit_normalized then
    raise exception 'You cannot change the unit while orders for this item are open.' using errcode = 'P0001';
  end if;

  update public.listings
     set name = btrim(p_name),
         category = p_category,
         condition = p_condition,
         area_id = p_area_id,
         quantity_on_hand = p_quantity,
         unit = btrim(p_unit),
         price_per_unit = p_price,
         pickup_window = btrim(p_pickup_window),
         notes = nullif(btrim(coalesce(p_notes, '')), ''),
         updated_at = now()
   where id = p_listing_id;
end;
$$;

create or replace function public.archive_listing(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_listing public.listings;
begin
  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found or v_listing.shop_id <> v_shop then
    raise exception 'Listing not found in your shop.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.deals d
    where (d.listing_id = p_listing_id or d.offered_listing_id = p_listing_id)
      and d.status in ('pending', 'held')
  ) then
    raise exception 'Finish, decline or cancel the open deals for this item first.' using errcode = 'P0001';
  end if;
  update public.listings set status = 'archived', updated_at = now() where id = p_listing_id;
end;
$$;

-- ---------------------------------------------------------------- stock requests

create or replace function public.create_stock_request(
  p_item_name text,
  p_category text,
  p_area_id uuid,
  p_quantity integer,
  p_unit text,
  p_needed_by timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_id uuid;
begin
  if p_item_name is null or char_length(btrim(p_item_name)) < 2 or char_length(btrim(p_item_name)) > 120 then
    raise exception 'Item name must be 2 to 120 characters.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.categories where slug = p_category) then
    raise exception 'Choose a valid category.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.areas where id = p_area_id) then
    raise exception 'Choose a valid area.' using errcode = '22023';
  end if;
  perform public._check_quantity(p_quantity);
  if p_unit is null or char_length(btrim(p_unit)) < 1 or char_length(btrim(p_unit)) > 30 then
    raise exception 'Enter a unit, for example pack or kg.' using errcode = '22023';
  end if;
  if p_needed_by is null then
    raise exception 'Enter when you need it by.' using errcode = '22023';
  end if;

  insert into public.stock_requests (shop_id, area_id, item_name, category, quantity, unit, needed_by)
  values (v_shop, p_area_id, btrim(p_item_name), p_category, p_quantity, btrim(p_unit), p_needed_by)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.close_stock_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
begin
  update public.stock_requests set status = 'closed'
   where id = p_request_id and shop_id = v_shop;
  if not found then
    raise exception 'Request not found in your shop.' using errcode = '42501';
  end if;
end;
$$;

-- Listings from other shops with the same normalized item name, category,
-- unit and area, that currently have enough available stock. Pickup windows
-- are returned for display only; they are not compared with needed_by.
create or replace function public.matching_listings(p_request_id uuid)
returns setof public.listings
language sql
stable
security invoker
set search_path = ''
as $$
  select l.*
  from public.stock_requests r
  join public.listings l
    on l.name_normalized = r.name_normalized
   and l.category = r.category
   and l.unit_normalized = r.unit_normalized
   and l.area_id = r.area_id
  where r.id = p_request_id
    and l.status = 'active'
    and l.shop_id <> r.shop_id
    and l.quantity_available >= r.quantity
  order by l.price_per_unit, l.created_at;
$$;

-- ---------------------------------------------------------------- deals

create or replace function public.place_order(p_listing_id uuid, p_quantity integer, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_listing public.listings;
  v_id uuid;
begin
  perform public._check_quantity(p_quantity);
  select * into v_listing from public.listings where id = p_listing_id;
  if not found or v_listing.status <> 'active' then
    raise exception 'This item is no longer listed.' using errcode = 'P0001';
  end if;
  if v_listing.shop_id = v_shop then
    raise exception 'You cannot order from your own shop.' using errcode = '42501';
  end if;
  if p_quantity > v_listing.quantity_available then
    raise exception 'Only % % available right now.', v_listing.quantity_available, v_listing.unit using errcode = 'P0001';
  end if;
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'Note must be 300 characters or fewer.' using errcode = '22023';
  end if;

  insert into public.deals (kind, buyer_shop_id, seller_shop_id, listing_id, quantity, item_name, unit,
                            unit_price, total_price, pickup_window, area_id, buyer_note)
  values ('order', v_shop, v_listing.shop_id, v_listing.id, p_quantity, v_listing.name, v_listing.unit,
          v_listing.price_per_unit, v_listing.price_per_unit * p_quantity, v_listing.pickup_window,
          v_listing.area_id, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.offer_swap(
  p_listing_id uuid,
  p_quantity integer,
  p_offered_listing_id uuid,
  p_offered_quantity integer,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_listing public.listings;
  v_offered public.listings;
  v_id uuid;
begin
  perform public._check_quantity(p_quantity, 'Quantity you want');
  perform public._check_quantity(p_offered_quantity, 'Quantity you offer');
  select * into v_listing from public.listings where id = p_listing_id;
  if not found or v_listing.status <> 'active' then
    raise exception 'This item is no longer listed.' using errcode = 'P0001';
  end if;
  if v_listing.shop_id = v_shop then
    raise exception 'You cannot swap with your own shop.' using errcode = '42501';
  end if;
  select * into v_offered from public.listings where id = p_offered_listing_id;
  if not found or v_offered.shop_id <> v_shop or v_offered.status <> 'active' then
    raise exception 'You can only offer one of your own active listings.' using errcode = '42501';
  end if;
  if p_quantity > v_listing.quantity_available then
    raise exception 'Only % % available right now.', v_listing.quantity_available, v_listing.unit using errcode = 'P0001';
  end if;
  if p_offered_quantity > v_offered.quantity_available then
    raise exception 'You only have % % of % available to offer.',
      v_offered.quantity_available, v_offered.unit, v_offered.name using errcode = 'P0001';
  end if;
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'Note must be 300 characters or fewer.' using errcode = '22023';
  end if;

  insert into public.deals (kind, buyer_shop_id, seller_shop_id, listing_id, quantity, item_name, unit,
                            unit_price, total_price, pickup_window, area_id,
                            offered_listing_id, offered_quantity, offered_item_name, offered_unit, buyer_note)
  values ('swap', v_shop, v_listing.shop_id, v_listing.id, p_quantity, v_listing.name, v_listing.unit,
          0, 0, v_listing.pickup_window, v_listing.area_id,
          v_offered.id, p_offered_quantity, v_offered.name, v_offered.unit,
          nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- Seller accepts. In one transaction: lock the deal, lock the listing(s) in a
-- fixed order, recheck stock, hold the quantity (both sides for a swap) and
-- move the deal to held. If any check fails nothing is held.
create or replace function public.accept_deal(p_deal_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_deal public.deals;
  v_row record;
begin
  select * into v_deal from public.deals where id = p_deal_id for update;
  if not found or (v_deal.seller_shop_id <> v_shop and v_deal.buyer_shop_id <> v_shop) then
    raise exception 'Deal not found.' using errcode = '42501';
  end if;
  if v_deal.seller_shop_id <> v_shop then
    raise exception 'Only the seller can accept this deal.' using errcode = '42501';
  end if;
  if v_deal.status <> 'pending' then
    raise exception 'This deal is no longer waiting for the seller.' using errcode = 'P0001';
  end if;

  -- Lock every listing involved, always in id order to avoid deadlocks.
  for v_row in
    select l.id, l.name, l.unit, l.status, l.quantity_available,
           case when l.id = v_deal.listing_id then v_deal.quantity else v_deal.offered_quantity end as needed
    from public.listings l
    where l.id in (v_deal.listing_id, v_deal.offered_listing_id)
    order by l.id
    for update
  loop
    if v_row.status <> 'active' then
      raise exception '% is no longer listed.', v_row.name using errcode = 'P0001';
    end if;
    if v_row.quantity_available < v_row.needed then
      raise exception 'Not enough stock: % has only % % available.', v_row.name, v_row.quantity_available, v_row.unit
        using errcode = 'P0001';
    end if;
  end loop;

  update public.listings set quantity_held = quantity_held + v_deal.quantity, updated_at = now()
   where id = v_deal.listing_id;
  if v_deal.kind = 'swap' then
    update public.listings set quantity_held = quantity_held + v_deal.offered_quantity, updated_at = now()
     where id = v_deal.offered_listing_id;
  end if;
  update public.deals set status = 'held', accepted_at = now() where id = p_deal_id;
end;
$$;

create or replace function public.decline_deal(p_deal_id uuid)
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
    raise exception 'Only the seller can decline this deal.' using errcode = '42501';
  end if;
  if v_deal.status <> 'pending' then
    raise exception 'Only deals waiting for the seller can be declined.' using errcode = 'P0001';
  end if;
  update public.deals
     set status = 'cancelled', cancel_reason = 'declined', cancelled_by_shop_id = v_shop, cancelled_at = now()
   where id = p_deal_id;
end;
$$;

-- Either shop may cancel before pickup. A held deal releases its hold here,
-- exactly once: the deal row is locked and its status checked first, so a
-- second cancel (or a cancel racing a pickup) finds it no longer open.
create or replace function public.cancel_deal(p_deal_id uuid)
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
  if v_deal.status = 'picked_up' then
    raise exception 'This deal was already picked up and cannot be cancelled.' using errcode = 'P0001';
  end if;
  if v_deal.status = 'cancelled' then
    raise exception 'This deal is already cancelled.' using errcode = 'P0001';
  end if;

  if v_deal.status = 'held' then
    perform 1 from public.listings
      where id in (v_deal.listing_id, v_deal.offered_listing_id)
      order by id for update;
    update public.listings set quantity_held = quantity_held - v_deal.quantity, updated_at = now()
     where id = v_deal.listing_id;
    if v_deal.kind = 'swap' then
      update public.listings set quantity_held = quantity_held - v_deal.offered_quantity, updated_at = now()
       where id = v_deal.offered_listing_id;
    end if;
  end if;

  update public.deals
     set status = 'cancelled',
         cancel_reason = case when v_shop = v_deal.buyer_shop_id then 'cancelled_by_buyer' else 'cancelled_by_seller' end,
         cancelled_by_shop_id = v_shop,
         cancelled_at = now()
   where id = p_deal_id;
end;
$$;

-- Seller confirms the buyer collected the goods. The held units leave
-- on-hand stock; available stock does not drop a second time.
create or replace function public.mark_picked_up(p_deal_id uuid)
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
    raise exception 'Only the seller can confirm pickup.' using errcode = '42501';
  end if;
  if v_deal.status <> 'held' then
    raise exception 'Only deals held for pickup can be marked as picked up.' using errcode = 'P0001';
  end if;

  perform 1 from public.listings
    where id in (v_deal.listing_id, v_deal.offered_listing_id)
    order by id for update;
  update public.listings
     set quantity_on_hand = quantity_on_hand - v_deal.quantity,
         quantity_held = quantity_held - v_deal.quantity,
         updated_at = now()
   where id = v_deal.listing_id;
  if v_deal.kind = 'swap' then
    update public.listings
       set quantity_on_hand = quantity_on_hand - v_deal.offered_quantity,
           quantity_held = quantity_held - v_deal.offered_quantity,
           updated_at = now()
     where id = v_deal.offered_listing_id;
  end if;
  update public.deals set status = 'picked_up', picked_up_at = now() where id = p_deal_id;
end;
$$;

-- Money received from completed (picked-up) orders sold by the caller's shop.
create or replace function public.completed_sales_total()
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(d.total_price), 0)::numeric
  from public.deals d
  where d.seller_shop_id = public.current_shop_id()
    and d.kind = 'order'
    and d.status = 'picked_up';
$$;

-- ---------------------------------------------------------------- privileges

revoke execute on all functions in schema public from public, anon;

grant execute on function public.normalize_text(text) to anon, authenticated;

grant execute on function
  public.current_shop_id(),
  public.matching_listings(uuid),
  public.create_shop(text, uuid),
  public.create_listing(text, text, public.item_condition, uuid, integer, text, numeric, text, text),
  public.update_listing(uuid, text, text, public.item_condition, uuid, integer, text, numeric, text, text),
  public.archive_listing(uuid),
  public.create_stock_request(text, text, uuid, integer, text, timestamptz),
  public.close_stock_request(uuid),
  public.place_order(uuid, integer, text),
  public.offer_swap(uuid, integer, uuid, integer, text),
  public.accept_deal(uuid),
  public.decline_deal(uuid),
  public.cancel_deal(uuid),
  public.mark_picked_up(uuid),
  public.completed_sales_total()
to authenticated;

-- Internal helpers are not part of the API.
revoke execute on function
  public._require_shop(),
  public._check_quantity(integer, text),
  public._check_listing_fields(text, text, uuid, text, numeric, text, text)
from authenticated;
