-- Restock: sign-up details for Google sign-in.
--
-- People sign in with Google (Supabase Auth). The first time, they finish
-- signing up by telling us about themselves and their shop. complete_signup()
-- saves the profile, the shop, its pickup contact and the membership together,
-- so nobody ends up half signed up.
--
-- Privacy: a shop's name, area and type stay public (they show on listings).
-- Its pickup address and phone are only visible to its own members and to a
-- shop it has an open (waiting or held) deal with. A person's profile is only
-- visible to that person.

-- ------------------------------------------------------------------ helpers

-- Turns "098480 12345", "+91 98480-12345" or "9848012345" into "+919848012345".
-- Returns null when it is not a valid Indian mobile number.
create or replace function public.normalize_in_mobile(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when d ~ '^[6-9][0-9]{9}$' then '+91' || d
    when d ~ '^0[6-9][0-9]{9}$' then '+91' || substr(d, 2)
    when d ~ '^91[6-9][0-9]{9}$' then '+' || d
    else null
  end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x;
$$;

-- ------------------------------------------------------------------ shops

alter table public.shops
  add column business_type text not null default 'other'
  check (business_type in ('cafe_restaurant', 'bakery', 'grocery', 'packaging_supplier', 'catering', 'other'));

-- ------------------------------------------------------------------ profiles

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 80),
  phone text not null check (phone ~ '^\+91[6-9][0-9]{9}$'),
  terms_accepted_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------ shop contacts

create table public.shop_contacts (
  shop_id uuid primary key references public.shops (id) on delete cascade,
  pickup_address text not null check (char_length(btrim(pickup_address)) between 10 and 200),
  phone text not null check (phone ~ '^\+91[6-9][0-9]{9}$'),
  gstin text check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ access

alter table public.profiles enable row level security;
alter table public.shop_contacts enable row level security;

revoke all on public.profiles, public.shop_contacts from anon, authenticated;
grant select on public.profiles, public.shop_contacts to authenticated;

create policy "people read their own profile"
  on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));

create policy "shops read their own contact and their open deal partners' contact"
  on public.shop_contacts for select to authenticated
  using (
    shop_id = (select public.current_shop_id())
    or exists (
      select 1 from public.deals d
      where d.status in ('pending', 'held')
        and (
          (d.buyer_shop_id = (select public.current_shop_id()) and d.seller_shop_id = shop_contacts.shop_id)
          or (d.seller_shop_id = (select public.current_shop_id()) and d.buyer_shop_id = shop_contacts.shop_id)
        )
    )
  );

-- ---------------------------------------------------------- complete_signup

-- The old create_shop() made a shop without contact details. Sign-up now goes
-- through complete_signup() only.
drop function if exists public.create_shop(text, uuid);

create or replace function public.complete_signup(
  p_full_name text,
  p_phone text,
  p_shop_name text,
  p_business_type text,
  p_area_id uuid,
  p_pickup_address text,
  p_shop_phone text,
  p_gstin text,
  p_accept_terms boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_phone text := public.normalize_in_mobile(p_phone);
  v_shop_phone text := public.normalize_in_mobile(coalesce(nullif(btrim(p_shop_phone), ''), p_phone));
  v_gstin text := nullif(upper(regexp_replace(coalesce(p_gstin, ''), '\s', '', 'g')), '');
  v_shop uuid;
begin
  if v_user is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;
  if exists (select 1 from public.shop_members where user_id = v_user) then
    raise exception 'You already belong to a shop.' using errcode = 'P0001';
  end if;
  if p_full_name is null or char_length(btrim(p_full_name)) not between 2 and 80 then
    raise exception 'Enter your full name.' using errcode = '22023';
  end if;
  if v_phone is null then
    raise exception 'Enter a valid 10-digit mobile number.' using errcode = '22023';
  end if;
  if p_shop_name is null or char_length(btrim(p_shop_name)) not between 2 and 80 then
    raise exception 'Enter a shop name.' using errcode = '22023';
  end if;
  if p_business_type is null or p_business_type not in ('cafe_restaurant', 'bakery', 'grocery', 'packaging_supplier', 'catering', 'other') then
    raise exception 'Choose the type of business.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.areas where id = p_area_id) then
    raise exception 'Choose a valid area.' using errcode = '22023';
  end if;
  if p_pickup_address is null or char_length(btrim(p_pickup_address)) not between 10 and 200 then
    raise exception 'Enter the pickup address (10 to 200 characters).' using errcode = '22023';
  end if;
  if v_shop_phone is null then
    raise exception 'Enter a valid 10-digit shop phone number.' using errcode = '22023';
  end if;
  if v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'GSTIN should be 15 characters, like 37ABCDE1234F1Z5. Leave it empty if you do not have one.' using errcode = '22023';
  end if;
  if p_accept_terms is not true then
    raise exception 'Please confirm the shop details and agree to the terms.' using errcode = '22023';
  end if;
  if exists (select 1 from public.shops where public.normalize_text(name) = public.normalize_text(p_shop_name)) then
    raise exception 'A shop with this name already exists.' using errcode = '23505';
  end if;

  insert into public.profiles (user_id, full_name, phone, terms_accepted_at)
  values (v_user, btrim(p_full_name), v_phone, now())
  on conflict (user_id) do update
    set full_name = excluded.full_name, phone = excluded.phone, terms_accepted_at = excluded.terms_accepted_at;

  insert into public.shops (name, area_id, business_type)
  values (btrim(p_shop_name), p_area_id, p_business_type)
  returning id into v_shop;

  insert into public.shop_contacts (shop_id, pickup_address, phone, gstin)
  values (v_shop, btrim(p_pickup_address), v_shop_phone, v_gstin);

  insert into public.shop_members (shop_id, user_id, role) values (v_shop, v_user, 'owner');
  return v_shop;
end;
$$;

revoke execute on function public.complete_signup(text, text, text, text, uuid, text, text, text, boolean) from public, anon;
grant execute on function public.complete_signup(text, text, text, text, uuid, text, text, text, boolean) to authenticated;
