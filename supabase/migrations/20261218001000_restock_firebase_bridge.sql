-- StockLoop: sign-in through Firebase (Google and mobile OTP).
--
-- The server endpoint /api/firebase-session checks a Firebase ID token, then
-- looks up the StockLoop login for that verified email or mobile number with
-- this function. Only the server's secret key (service_role) may call it.
create or replace function public.find_login(p_email text, p_phone text)
returns table (user_id uuid, email text, phone_verified boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text, (u.phone is not null and u.phone_confirmed_at is not null)
  from auth.users u
  where (nullif(btrim(p_email), '') is not null and lower(u.email) = lower(btrim(p_email)))
     or (nullif(btrim(p_phone), '') is not null and (
           u.phone in (p_phone, substr(p_phone, 2))
           or exists (select 1 from public.profiles p where p.user_id = u.id and p.phone = p_phone)))
  order by (lower(u.email) = lower(coalesce(btrim(p_email), ''))) desc, u.created_at
  limit 1;
$$;

revoke execute on function public.find_login(text, text) from public, anon, authenticated;
grant execute on function public.find_login(text, text) to service_role;
