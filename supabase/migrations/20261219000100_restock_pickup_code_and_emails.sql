-- Pickup code and order emails.
--
-- 1. When a seller accepts a deal, StockLoop makes a 4-digit pickup code. Only the
--    buyer can read it (get_pickup_code). At pickup the buyer tells the seller the
--    code and the seller enters it in mark_picked_up, like a delivery OTP.
-- 2. deal_emails records which order emails were already sent, so each email goes
--    out once. Only the server (service_role) reads deal details for emails.

-- ------------------------------------------------------------- pickup codes

create table public.deal_pickup_codes (
  deal_id uuid primary key references public.deals (id) on delete cascade,
  code text not null check (code ~ '^[0-9]{4}$'),
  created_at timestamptz not null default now()
);
alter table public.deal_pickup_codes enable row level security;
revoke all on public.deal_pickup_codes from anon, authenticated;

-- A deal that becomes held gets a code (once).
create or replace function public._make_pickup_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'held' and (old.status is distinct from 'held') then
    insert into public.deal_pickup_codes (deal_id, code)
    values (new.id, lpad((floor(random() * 10000))::int::text, 4, '0'))
    on conflict (deal_id) do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function public._make_pickup_code() from public, anon, authenticated;

create trigger deals_make_pickup_code
  after update of status on public.deals
  for each row execute function public._make_pickup_code();

-- The buyer reads the code for their own held deal.
create or replace function public.get_pickup_code(p_deal_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_code text;
begin
  select c.code into v_code
    from public.deal_pickup_codes c
    join public.deals d on d.id = c.deal_id
   where c.deal_id = p_deal_id
     and d.buyer_shop_id = v_shop
     and d.status = 'held';
  return v_code;
end;
$$;

-- Seller confirms pickup with the buyer's code. Deals accepted before codes
-- existed have no code row and need none.
drop function if exists public.mark_picked_up(uuid);
create or replace function public.mark_picked_up(p_deal_id uuid, p_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_deal public.deals;
  v_pc public.deal_pickup_codes;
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

  select * into v_pc from public.deal_pickup_codes where deal_id = p_deal_id;
  if found then
    if p_code is null or btrim(p_code) = '' then
      raise exception 'Enter the 4-digit pickup code from the buyer.' using errcode = 'P0001';
    end if;
    if btrim(p_code) <> v_pc.code then
      raise exception 'That pickup code is not right. Ask the buyer for the code in their My Deals page or order email.' using errcode = 'P0001';
    end if;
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

revoke execute on function public.get_pickup_code(uuid) from public, anon;
revoke execute on function public.mark_picked_up(uuid, text) from public, anon;
grant execute on function public.get_pickup_code(uuid) to authenticated;
grant execute on function public.mark_picked_up(uuid, text) to authenticated;

-- ------------------------------------------------------------- order emails

create table public.deal_emails (
  deal_id uuid not null references public.deals (id) on delete cascade,
  event text not null check (event in ('placed', 'accepted', 'declined', 'cancelled', 'picked_up')),
  sent_at timestamptz not null default now(),
  primary key (deal_id, event)
);
alter table public.deal_emails enable row level security;
revoke all on public.deal_emails from anon, authenticated;

-- Server only: everything an order email needs, if p_user_id belongs to the deal's
-- buyer or seller shop. Returns no row otherwise.
create or replace function public.deal_email_info(p_deal_id uuid, p_user_id uuid)
returns table (
  deal_id uuid,
  kind text,
  status text,
  cancel_reason text,
  item_name text,
  quantity numeric,
  unit text,
  total_price numeric,
  offered_item_name text,
  offered_quantity numeric,
  offered_unit text,
  buyer_shop text,
  buyer_email text,
  buyer_phone text,
  seller_shop text,
  seller_email text,
  seller_phone text,
  seller_address text,
  pickup_code text
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.kind::text, d.status::text, d.cancel_reason::text, d.item_name, d.quantity::numeric, d.unit,
         d.total_price::numeric, d.offered_item_name, d.offered_quantity::numeric, d.offered_unit,
         bs.name, bu.email::text, bc.phone,
         ss.name, su.email::text, sc.phone, sc.pickup_address,
         pc.code
    from public.deals d
    join public.shops bs on bs.id = d.buyer_shop_id
    join public.shops ss on ss.id = d.seller_shop_id
    left join public.shop_contacts bc on bc.shop_id = d.buyer_shop_id
    left join public.shop_contacts sc on sc.shop_id = d.seller_shop_id
    left join lateral (
      select u.email from public.shop_members m join auth.users u on u.id = m.user_id
       where m.shop_id = d.buyer_shop_id order by (m.role = 'owner') desc, m.created_at limit 1
    ) bu on true
    left join lateral (
      select u.email from public.shop_members m join auth.users u on u.id = m.user_id
       where m.shop_id = d.seller_shop_id order by (m.role = 'owner') desc, m.created_at limit 1
    ) su on true
    left join public.deal_pickup_codes pc on pc.deal_id = d.id
   where d.id = p_deal_id
     and exists (
       select 1 from public.shop_members m
        where m.user_id = p_user_id and m.shop_id in (d.buyer_shop_id, d.seller_shop_id)
     );
$$;

-- Server only: records an email as sent. Returns false if it was already sent.
create or replace function public.claim_deal_email(p_deal_id uuid, p_event text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.deal_emails (deal_id, event) values (p_deal_id, p_event);
  return true;
exception when unique_violation then
  return false;
end;
$$;

-- Server only: undo a claim when the email could not be sent, so it can be retried.
create or replace function public.release_deal_email(p_deal_id uuid, p_event text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.deal_emails where deal_id = p_deal_id and event = p_event;
$$;

revoke execute on function public.deal_email_info(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.claim_deal_email(uuid, text) from public, anon, authenticated;
revoke execute on function public.release_deal_email(uuid, text) from public, anon, authenticated;
grant execute on function public.deal_email_info(uuid, uuid) to service_role;
grant execute on function public.claim_deal_email(uuid, text) to service_role;
grant execute on function public.release_deal_email(uuid, text) to service_role;
