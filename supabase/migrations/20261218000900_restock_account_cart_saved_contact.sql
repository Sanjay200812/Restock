-- StockLoop: saved items, cart, account updates and "Contact us".
--
-- * saved_items / cart_items: one row per (person, listing). People read only
--   their own rows. Every change goes through a function that checks it, as
--   for the rest of the app (no direct table writes from the API roles).
-- * update_my_account(): edit your name and your business details.
-- * support_messages: "Contact us" messages. Nobody can read them through the
--   API; the project owner reads them in the Supabase dashboard.

-- ------------------------------------------------------------- saved & cart

create table public.saved_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create table public.cart_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete cascade,
  quantity integer not null check (quantity between 1 and 1000000),
  updated_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create index saved_items_listing_idx on public.saved_items (listing_id);
create index cart_items_listing_idx on public.cart_items (listing_id);

alter table public.saved_items enable row level security;
alter table public.cart_items enable row level security;
revoke all on public.saved_items, public.cart_items from anon, authenticated;
grant select on public.saved_items, public.cart_items to authenticated;

create policy "people see their own saved items" on public.saved_items
  for select to authenticated using (user_id = (select auth.uid()));
create policy "people see their own cart" on public.cart_items
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.set_saved(p_listing_id uuid, p_saved boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;
  if p_saved is not true then
    delete from public.saved_items where user_id = v_user and listing_id = p_listing_id;
    return;
  end if;
  if not exists (select 1 from public.listings where id = p_listing_id and status = 'active') then
    raise exception 'This item is no longer listed.' using errcode = 'P0002';
  end if;
  insert into public.saved_items (user_id, listing_id) values (v_user, p_listing_id)
  on conflict do nothing;
end;
$$;

-- Sets how many of a listing are in your cart; 0 removes it.
create or replace function public.set_cart_quantity(p_listing_id uuid, p_quantity integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_shop uuid := public.current_shop_id();
  v_listing public.listings;
begin
  if v_user is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    delete from public.cart_items where user_id = v_user and listing_id = p_listing_id;
    return;
  end if;
  if v_shop is null then
    raise exception 'Create your StockLoop account first.' using errcode = 'P0001';
  end if;
  select * into v_listing from public.listings where id = p_listing_id;
  if v_listing.id is null or v_listing.status <> 'active' then
    raise exception 'This item is no longer listed.' using errcode = 'P0002';
  end if;
  if v_listing.shop_id = v_shop then
    raise exception 'This is your own listing.' using errcode = 'P0001';
  end if;
  if p_quantity > v_listing.quantity_available then
    raise exception 'Only % % available.', v_listing.quantity_available, v_listing.unit using errcode = 'P0001';
  end if;
  insert into public.cart_items (user_id, listing_id, quantity) values (v_user, p_listing_id, p_quantity)
  on conflict (user_id, listing_id) do update set quantity = excluded.quantity, updated_at = now();
end;
$$;

-- ----------------------------------------------------------------- account

create or replace function public.update_my_account(
  p_full_name text,
  p_shop_name text,
  p_business_type text,
  p_pickup_address text,
  p_shop_phone text,
  p_gstin text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_shop uuid;
  v_shop_phone text := public.normalize_in_mobile(p_shop_phone);
  v_gstin text := nullif(upper(regexp_replace(coalesce(p_gstin, ''), '\s', '', 'g')), '');
begin
  if v_user is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;
  select shop_id into v_shop from public.shop_members where user_id = v_user and role = 'owner';
  if v_shop is null then
    raise exception 'Only the shop owner can change these details.' using errcode = '42501';
  end if;
  if p_full_name is null or char_length(btrim(p_full_name)) not between 2 and 80 then
    raise exception 'Enter your full name.' using errcode = '22023';
  end if;
  if p_shop_name is null or char_length(btrim(p_shop_name)) not between 2 and 80 then
    raise exception 'Enter a shop name.' using errcode = '22023';
  end if;
  if p_business_type is null or p_business_type not in ('cafe_restaurant', 'bakery', 'grocery', 'packaging_supplier', 'catering', 'other') then
    raise exception 'Choose the type of business.' using errcode = '22023';
  end if;
  if p_pickup_address is null or char_length(btrim(p_pickup_address)) not between 10 and 200 then
    raise exception 'Enter the full shop address (10 to 200 characters).' using errcode = '22023';
  end if;
  if v_shop_phone is null then
    raise exception 'Enter a valid 10-digit shop phone number.' using errcode = '22023';
  end if;
  if v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'GSTIN should be 15 characters, like 37ABCDE1234F1Z5. Leave it empty if you do not have one.' using errcode = '22023';
  end if;
  if exists (select 1 from public.shops where public.normalize_text(name) = public.normalize_text(p_shop_name) and id <> v_shop) then
    raise exception 'A shop with this name already exists.' using errcode = '23505';
  end if;

  update public.profiles set full_name = btrim(p_full_name) where user_id = v_user;
  update public.shops set name = btrim(p_shop_name), business_type = p_business_type where id = v_shop;
  insert into public.shop_contacts (shop_id, pickup_address, phone, gstin, updated_at)
  values (v_shop, btrim(p_pickup_address), v_shop_phone, v_gstin, now())
  on conflict (shop_id) do update
    set pickup_address = excluded.pickup_address, phone = excluded.phone, gstin = excluded.gstin, updated_at = now();
end;
$$;

-- -------------------------------------------------------------- contact us

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (phone is null or phone ~ '^\+91[6-9][0-9]{9}$'),
  topic text not null check (topic in ('order', 'account', 'listing', 'feedback', 'other')),
  message text not null check (char_length(btrim(message)) between 10 and 2000),
  created_at timestamptz not null default now()
);
create index support_messages_email_time_idx on public.support_messages (lower(email), created_at desc);
alter table public.support_messages enable row level security;
revoke all on public.support_messages from anon, authenticated;

create or replace function public.send_support_message(
  p_name text,
  p_email text,
  p_phone text,
  p_topic text,
  p_message text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := case when nullif(btrim(coalesce(p_phone, '')), '') is null then null else public.normalize_in_mobile(p_phone) end;
  v_id uuid;
begin
  if p_name is null or char_length(btrim(p_name)) not between 2 and 80 then
    raise exception 'Enter your name.' using errcode = '22023';
  end if;
  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address so we can reply.' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_phone, '')), '') is not null and v_phone is null then
    raise exception 'Enter a valid 10-digit mobile number, or leave it empty.' using errcode = '22023';
  end if;
  if p_topic is null or p_topic not in ('order', 'account', 'listing', 'feedback', 'other') then
    raise exception 'Choose what your message is about.' using errcode = '22023';
  end if;
  if p_message is null or char_length(btrim(p_message)) not between 10 and 2000 then
    raise exception 'Write your message (10 to 2000 characters).' using errcode = '22023';
  end if;
  if (select count(*) from public.support_messages
       where lower(email) = v_email and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'You have sent several messages in the last hour. Please wait before sending another.' using errcode = 'P0001';
  end if;
  insert into public.support_messages (user_id, name, email, phone, topic, message)
  values ((select auth.uid()), btrim(p_name), v_email, v_phone, p_topic, btrim(p_message))
  returning id into v_id;
  return v_id;
end;
$$;

-- ------------------------------------------------------------------ access

revoke execute on function public.set_saved(uuid, boolean) from public, anon;
revoke execute on function public.set_cart_quantity(uuid, integer) from public, anon;
revoke execute on function public.update_my_account(text, text, text, text, text, text) from public, anon;
revoke execute on function public.send_support_message(text, text, text, text, text) from public;
grant execute on function public.set_saved(uuid, boolean) to authenticated;
grant execute on function public.set_cart_quantity(uuid, integer) to authenticated;
grant execute on function public.update_my_account(text, text, text, text, text, text) to authenticated;
grant execute on function public.send_support_message(text, text, text, text, text) to anon, authenticated;
