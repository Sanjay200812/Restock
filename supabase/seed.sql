-- StockLoop demo/test seed data. FICTIONAL shops only. Not part of the migrations.
-- Safe to run more than once. Do not run this on a project with real shops
-- unless you want these demo shops to appear in the catalogue.

-- Areas and categories come from migration 20261218000400_restock_reference_data.sql.

insert into public.shops (id, name, area_id, business_type) values
  ('5a000000-0000-4000-8000-000000000001', 'Mothadaka Cafe',        'a0000000-0000-4000-8000-000000000001', 'cafe_restaurant'),
  ('5a000000-0000-4000-8000-000000000002', 'Palnadu Packaging',     'a0000000-0000-4000-8000-000000000001', 'packaging_supplier'),
  ('5a000000-0000-4000-8000-000000000003', 'Brodipet Bake Supplies','a0000000-0000-4000-8000-000000000002', 'bakery')
on conflict (id) do nothing;

-- Fictional pickup contacts (made-up addresses and numbers).
insert into public.shop_contacts (shop_id, pickup_address, phone) values
  ('5a000000-0000-4000-8000-000000000001', 'Shop 4, Main Road, near Clock Tower, Narasaraopet', '+919000000001'),
  ('5a000000-0000-4000-8000-000000000002', 'Godown 2, Market Yard Road, Narasaraopet',         '+919000000002'),
  ('5a000000-0000-4000-8000-000000000003', '2nd Line, Brodipet, Guntur',                        '+919000000003')
on conflict (shop_id) do nothing;

insert into public.listings
  (id, shop_id, area_id, name, category, condition, unit, price_per_unit, quantity_on_hand, pickup_window, notes)
values
  -- The demo listing: 20 packs of takeaway boxes at ₹100 per pack, Narasaraopet.
  ('1b000000-0000-4000-8000-000000000001', '5a000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001',
   'Takeaway boxes', 'packaging', 'new', 'pack', 100.00, 20, 'Mon–Sat, 10am–6pm',
   '50 boxes per pack, 500 ml, with lids.'),
  -- Same shop, different area: must NOT appear when browsing Narasaraopet.
  ('1b000000-0000-4000-8000-000000000002', '5a000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002',
   'Paper cups 200 ml', 'disposables', 'new', 'pack', 60.00, 30, 'Tue & Thu, 11am–4pm (Guntur godown)', null),
  -- A Guntur-only shop: must only show up under Guntur.
  ('1b000000-0000-4000-8000-000000000003', '5a000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002',
   'Cake boxes 8 inch', 'packaging', 'like_new', 'pack', 150.00, 12, 'Daily, 9am–1pm', 'Slightly dented outer carton.'),
  -- Mothadaka Cafe's own extra stock, used for the swap demo.
  ('1b000000-0000-4000-8000-000000000004', '5a000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   'Paper straws', 'disposables', 'new', 'pack', 40.00, 15, 'Daily, 3pm–8pm', '100 straws per pack.')
on conflict (id) do nothing;
