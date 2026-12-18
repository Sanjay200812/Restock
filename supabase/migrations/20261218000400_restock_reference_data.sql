-- Restock: reference data (areas and categories). Not demo data.
-- Add more areas later with: insert into public.areas (name) values ('Your town');

insert into public.areas (id, name) values
  ('a0000000-0000-4000-8000-000000000001', 'Narasaraopet'),
  ('a0000000-0000-4000-8000-000000000002', 'Guntur'),
  ('a0000000-0000-4000-8000-000000000003', 'Chilakaluripet')
on conflict (id) do nothing;

insert into public.categories (slug, label, sort_order) values
  ('packaging', 'Packaging', 1),
  ('disposables', 'Cups, plates & cutlery', 2),
  ('ingredients', 'Ingredients', 3),
  ('cleaning', 'Cleaning supplies', 4),
  ('stationery', 'Stationery & labels', 5),
  ('other', 'Other', 99)
on conflict (slug) do nothing;
