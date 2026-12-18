-- Restock: access rules
-- Reads go through Row Level Security. All writes go through the database
-- functions in the next migration, which work out the caller's shop from
-- auth.uid() and their membership. The browser never sends "act as shop X".

-- The caller's shop, derived from the signed-in user. NULL when signed out
-- or when the user has not set up a shop yet.
create or replace function public.current_shop_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.shop_id
  from public.shop_members m
  where m.user_id = (select auth.uid())
  limit 1;
$$;

alter table public.areas enable row level security;
alter table public.categories enable row level security;
alter table public.shops enable row level security;
alter table public.shop_members enable row level security;
alter table public.listings enable row level security;
alter table public.stock_requests enable row level security;
alter table public.deals enable row level security;

-- No direct writes from the API roles. Supabase grants broad table
-- privileges to anon/authenticated by default, so take them away here.
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon, authenticated;
grant select on public.areas, public.categories, public.shops, public.listings to anon, authenticated;
grant select on public.shop_members, public.stock_requests, public.deals to authenticated;
revoke all on public.shop_members, public.stock_requests, public.deals from anon;

-- Anyone may browse areas, categories and shop names.
create policy "areas are public" on public.areas for select to anon, authenticated using (true);
create policy "categories are public" on public.categories for select to anon, authenticated using (true);
create policy "shops are public" on public.shops for select to anon, authenticated using (true);

-- A user can see only their own membership row.
create policy "see own membership" on public.shop_members
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Active listings are the public catalogue. A shop also sees its own archived ones.
create policy "active listings are public" on public.listings
  for select to anon, authenticated
  using (status = 'active');
create policy "shops see their own listings" on public.listings
  for select to authenticated
  using (shop_id = (select public.current_shop_id()));

-- Signed-in shops can see open stock requests (to help each other) and their own.
create policy "signed-in shops see open requests" on public.stock_requests
  for select to authenticated
  using (status = 'open' or shop_id = (select public.current_shop_id()));

-- Only members of the buyer or seller shop can see a deal.
create policy "deal parties only" on public.deals
  for select to authenticated
  using (
    buyer_shop_id = (select public.current_shop_id())
    or seller_shop_id = (select public.current_shop_id())
  );

revoke execute on function public.current_shop_id() from public, anon;
grant execute on function public.current_shop_id() to authenticated;
