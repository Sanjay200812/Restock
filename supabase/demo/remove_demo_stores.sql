-- Removes every demo store made by demo_stores.sql: its deals, stock, requests,
-- contacts, profiles, memberships and sign-in accounts. Real shops are untouched.
begin;
delete from public.deals
 where buyer_shop_id in (select id from public.shops where is_demo)
    or seller_shop_id in (select id from public.shops where is_demo);
delete from public.profiles where user_id in (select m.user_id from public.shop_members m join public.shops s on s.id = m.shop_id where s.is_demo);
create temporary table demo_users on commit drop as
  select m.user_id from public.shop_members m join public.shops s on s.id = m.shop_id where s.is_demo;
delete from public.shops where is_demo;          -- cascades to listings, requests, members, contacts
delete from auth.users where id in (select user_id from demo_users) and raw_app_meta_data ->> 'demo' = 'true';
commit;
