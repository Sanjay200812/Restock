-- StockLoop: areas with a map position, Mothadaka, kirana categories, demo flag.
--
-- * Each area gets the latitude and longitude of its town centre, so the home
--   page can pick the nearest area from the visitor's location (the location
--   never leaves the browser; only the area list is downloaded).
-- * Mothadaka (Tadikonda mandal, Guntur district) is added as a fourth area.
-- * Categories for everyday kirana goods are added and sorted first.
-- * shops.is_demo marks the sample stores used for testing, so the app can label
--   them and supabase/demo/remove_demo_stores.sql can take them all out later.

-- ------------------------------------------------------------------ areas

alter table public.areas
  add column if not exists latitude double precision check (latitude between -90 and 90),
  add column if not exists longitude double precision check (longitude between -180 and 180);

insert into public.areas (id, name) values
  ('a0000000-0000-4000-8000-000000000004', 'Mothadaka')
on conflict (id) do nothing;

update public.areas a set latitude = v.lat, longitude = v.lng
from (values
  ('a0000000-0000-4000-8000-000000000001'::uuid, 16.2350, 80.0493),  -- Narasaraopet
  ('a0000000-0000-4000-8000-000000000002'::uuid, 16.3067, 80.4365),  -- Guntur
  ('a0000000-0000-4000-8000-000000000003'::uuid, 16.0896, 80.1673),  -- Chilakaluripet
  ('a0000000-0000-4000-8000-000000000004'::uuid, 16.4707, 80.4031)   -- Mothadaka
) as v(id, lat, lng)
where a.id = v.id;

-- ------------------------------------------------------------- categories

insert into public.categories (slug, label, sort_order) values
  ('staples', 'Rice, atta & dal', 1),
  ('oils', 'Oil & ghee', 2),
  ('spices', 'Spices & masala', 3),
  ('snacks', 'Snacks & biscuits', 4),
  ('beverages', 'Tea, coffee & drinks', 5),
  ('personal_care', 'Soaps & personal care', 6)
on conflict (slug) do update set label = excluded.label, sort_order = excluded.sort_order;

update public.categories c set sort_order = v.ord
from (values ('cleaning', 7), ('packaging', 8), ('disposables', 9), ('ingredients', 10), ('stationery', 11), ('other', 99))
  as v(slug, ord)
where c.slug = v.slug;

-- ------------------------------------------------------------------ shops

alter table public.shops add column if not exists is_demo boolean not null default false;
