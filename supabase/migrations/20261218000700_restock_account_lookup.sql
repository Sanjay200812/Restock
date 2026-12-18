-- StockLoop: find out whether an account exists before signing in or up.
--
-- The sign-in screen works like this:
--   * Email + password: if the password is refused, account_status(email) says
--     whether the email has no account (→ go to Create account), has a password
--     (→ wrong password), or signs in only with Google.
--   * Mobile + SMS code: account_status(phone) is checked BEFORE an SMS is sent,
--     so an unknown number goes to Create account and never makes a new login.
--   * One email and one mobile number belong to one account only.
--
-- account_status() only answers "none / which way to sign in". It never returns
-- names, ids or any other account detail.

-- ------------------------------------------------------------ one per account

create unique index if not exists profiles_phone_key on public.profiles (phone);
create unique index if not exists profiles_email_key on public.profiles (lower(email));

-- ------------------------------------------------------------ account_status

create or replace function public.account_status(p_email text default null, p_phone text default null)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text := lower(nullif(btrim(coalesce(p_email, '')), ''));
  v_phone text := public.normalize_in_mobile(p_phone);
  v_has_password boolean;
begin
  if v_email is not null then
    if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      return 'invalid';
    end if;
    select coalesce(u.encrypted_password, '') <> ''
      into v_has_password
      from auth.users u
     where lower(u.email) = v_email
     limit 1;
    if found then
      -- 'password': email + password works. 'google': the login has no password yet.
      return case when v_has_password then 'password' else 'google' end;
    end if;
    -- The email is on a profile but not on the login (an older mobile-only account).
    if exists (select 1 from public.profiles p where lower(p.email) = v_email) then
      return 'mobile';
    end if;
    return 'none';
  end if;

  if p_phone is not null and btrim(p_phone) <> '' then
    if v_phone is null then
      return 'invalid';
    end if;
    -- Supabase Auth keeps phone numbers without the '+'.
    if exists (select 1 from auth.users u where u.phone in (v_phone, substr(v_phone, 2))) then
      return 'verified';
    end if;
    -- The number is on a profile but was never confirmed by SMS on the login.
    if exists (select 1 from public.profiles p where p.phone = v_phone) then
      return 'unverified';
    end if;
    return 'none';
  end if;

  return 'invalid';
end;
$$;

revoke execute on function public.account_status(text, text) from public;
grant execute on function public.account_status(text, text) to anon, authenticated;

-- ---------------------------------------------------------- complete_signup

-- Same arguments as before. New: an email or mobile number that already belongs
-- to another account is refused, so nobody makes a second account by mistake.
create or replace function public.complete_signup(
  p_full_name text,
  p_phone text,
  p_email text,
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
  v_auth_email text;
  v_auth_phone text;
  v_email text;
  v_phone text;
  v_shop_phone text;
  v_gstin text := nullif(upper(regexp_replace(coalesce(p_gstin, ''), '\s', '', 'g')), '');
  v_shop uuid;
begin
  if v_user is null then
    raise exception 'Please sign in first.' using errcode = '28000';
  end if;
  if exists (select 1 from public.shop_members where user_id = v_user) then
    raise exception 'You already belong to a shop.' using errcode = 'P0001';
  end if;

  -- What the person signed in with is already verified by Supabase Auth, so it wins.
  select nullif(btrim(u.email), ''), nullif(btrim(u.phone), '')
    into v_auth_email, v_auth_phone
    from auth.users u where u.id = v_user;
  v_email := lower(coalesce(v_auth_email, nullif(btrim(p_email), '')));
  v_phone := public.normalize_in_mobile(coalesce(v_auth_phone, p_phone));
  v_shop_phone := public.normalize_in_mobile(coalesce(nullif(btrim(p_shop_phone), ''), v_phone));

  if p_full_name is null or char_length(btrim(p_full_name)) not between 2 and 80 then
    raise exception 'Enter your full name.' using errcode = '22023';
  end if;
  if v_email is null or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  if v_phone is null then
    raise exception 'Enter a valid 10-digit mobile number.' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p where lower(p.email) = v_email and p.user_id <> v_user)
     or exists (select 1 from auth.users u where lower(u.email) = v_email and u.id <> v_user) then
    raise exception 'An account with this email already exists. Sign in with it instead.' using errcode = '23505';
  end if;
  if exists (select 1 from public.profiles p where p.phone = v_phone and p.user_id <> v_user)
     or exists (select 1 from auth.users u where u.phone in (v_phone, substr(v_phone, 2)) and u.id <> v_user) then
    raise exception 'An account with this mobile number already exists. Sign in with it instead.' using errcode = '23505';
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
    raise exception 'Enter the full shop address (10 to 200 characters).' using errcode = '22023';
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

  insert into public.profiles (user_id, full_name, phone, email, terms_accepted_at)
  values (v_user, btrim(p_full_name), v_phone, v_email, now())
  on conflict (user_id) do update
    set full_name = excluded.full_name, phone = excluded.phone, email = excluded.email,
        terms_accepted_at = excluded.terms_accepted_at;

  insert into public.shops (name, area_id, business_type)
  values (btrim(p_shop_name), p_area_id, p_business_type)
  returning id into v_shop;

  insert into public.shop_contacts (shop_id, pickup_address, phone, gstin)
  values (v_shop, btrim(p_pickup_address), v_shop_phone, v_gstin);

  insert into public.shop_members (shop_id, user_id, role) values (v_shop, v_user, 'owner');
  return v_shop;
end;
$$;

revoke execute on function public.complete_signup(text, text, text, text, text, uuid, text, text, text, boolean) from public, anon;
grant execute on function public.complete_signup(text, text, text, text, text, uuid, text, text, text, boolean) to authenticated;
