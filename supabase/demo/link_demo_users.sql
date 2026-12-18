-- Link two demo logins to the fictional demo shops.
-- Run this in the Supabase Dashboard → SQL Editor AFTER:
--   1. running supabase/seed.sql, and
--   2. creating two users in Authentication → Users → "Add user"
--      (choose your own passwords there; never commit them).
-- Replace the two example emails below with the emails you used.

with wanted(email, shop_id) as (
  values
    ('cafe-demo@example.com',      '5a000000-0000-4000-8000-000000000001'::uuid),  -- Mothadaka Cafe (buyer)
    ('packaging-demo@example.com', '5a000000-0000-4000-8000-000000000002'::uuid)   -- Palnadu Packaging (seller)
)
insert into public.shop_members (shop_id, user_id, role)
select w.shop_id, u.id, 'owner'
from wanted w
join auth.users u on lower(u.email) = lower(w.email)
on conflict do nothing;

-- Check: should list both shops with their login email.
select s.name as shop, u.email
from public.shop_members m
join public.shops s on s.id = m.shop_id
join auth.users u on u.id = m.user_id
where m.shop_id in ('5a000000-0000-4000-8000-000000000001', '5a000000-0000-4000-8000-000000000002');
