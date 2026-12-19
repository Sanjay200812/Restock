-- Restock: a photo for each listing.
--
-- The seller may upload a photo (optional). If they don't, the app makes one
-- with AI after the item is posted. Photos are made small in the browser
-- (about 640 px, JPEG) before they are saved, so each one is a few dozen KB.
-- They are kept in the database and served, with long caching, by
-- /api/listing-photo?id=<listing>&v=<photo_at>.

alter table public.listings
  add column photo_at timestamptz,
  add column photo_source text check (photo_source is null or photo_source in ('upload', 'generated'));

create table public.listing_photos (
  listing_id uuid primary key references public.listings (id) on delete cascade,
  mime text not null check (mime in ('image/jpeg', 'image/webp', 'image/png')),
  data bytea not null check (octet_length(data) between 100 and 400000),
  updated_at timestamptz not null default now()
);

alter table public.listing_photos enable row level security;
-- No direct table access: photos are written and read through the functions below.
revoke all on public.listing_photos from anon, authenticated;

-- Seller: save (or replace) the photo of one of your listings.
create or replace function public.set_listing_photo(p_listing_id uuid, p_mime text, p_base64 text, p_source text default 'upload')
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
  v_data bytea;
  v_at timestamptz := now();
begin
  if not exists (select 1 from public.listings where id = p_listing_id and shop_id = v_shop) then
    raise exception 'Listing not found in your shop.' using errcode = '42501';
  end if;
  if p_mime not in ('image/jpeg', 'image/webp', 'image/png') then
    raise exception 'Use a JPEG, WebP or PNG photo.' using errcode = '22023';
  end if;
  if p_source not in ('upload', 'generated') then
    raise exception 'Unknown photo source.' using errcode = '22023';
  end if;
  begin
    v_data := decode(p_base64, 'base64');
  exception when others then
    raise exception 'That photo could not be read.' using errcode = '22023';
  end;
  if octet_length(v_data) < 100 or octet_length(v_data) > 400000 then
    raise exception 'That photo is too large. Try a smaller one.' using errcode = '22023';
  end if;
  insert into public.listing_photos (listing_id, mime, data, updated_at)
  values (p_listing_id, p_mime, v_data, v_at)
  on conflict (listing_id) do update set mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at;
  update public.listings set photo_at = v_at, photo_source = p_source where id = p_listing_id;
  return v_at;
end;
$$;

create or replace function public.remove_listing_photo(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop uuid := public._require_shop();
begin
  if not exists (select 1 from public.listings where id = p_listing_id and shop_id = v_shop) then
    raise exception 'Listing not found in your shop.' using errcode = '42501';
  end if;
  delete from public.listing_photos where listing_id = p_listing_id;
  update public.listings set photo_at = null, photo_source = null where id = p_listing_id;
end;
$$;

-- Anyone: the photo of a listed (active) item, or of your own listing.
create or replace function public.listing_photo(p_listing_id uuid)
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select json_build_object('mime', p.mime, 'data', translate(encode(p.data, 'base64'), E'\n', ''), 'at', p.updated_at)
    from public.listing_photos p
    join public.listings l on l.id = p.listing_id
   where p.listing_id = p_listing_id
     and (l.status = 'active' or l.shop_id = public.current_shop_id());
$$;

revoke execute on function
  public.set_listing_photo(uuid, text, text, text),
  public.remove_listing_photo(uuid),
  public.listing_photo(uuid)
from public, anon;

grant execute on function public.set_listing_photo(uuid, text, text, text), public.remove_listing_photo(uuid) to authenticated;
grant execute on function public.listing_photo(uuid) to anon, authenticated;
