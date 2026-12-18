-- StockLoop sample stores: 9 fictional shops (3 per area: Guntur, Narasaraopet,
-- Mothadaka) for trying the site. Every name, address and phone number is made up.
-- Shops are flagged shops.is_demo = true; remove_demo_stores.sql deletes all of it.
-- Logins are stockloop1@demo.com ... stockloop9@demo.com. The password hash is filled
-- in when this is run ({{DEMO_PASSWORD_HASH}}); the password is kept only in the
-- git-ignored store-accounts.local.md, never in git. demo.com addresses are never emailed.

begin;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change, is_sso_user, is_anonymous) values
('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'stockloop1@demo.com', '{{DEMO_PASSWORD_HASH}}', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Ravi Teja Kondapalli"}', now(), now(), '', '', '', '', false, false),
('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'stockloop2@demo.com', '{{DEMO_PASSWORD_HASH}}', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Padmavathi Gudivada"}', now(), now(), '', '', '', '', false, false),
('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'stockloop3@demo.com', '{{DEMO_PASSWORD_HASH}}', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Shaik Mastan Vali"}', now(), now(), '', '', '', '', false, false),
('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'stockloop4@demo.com', '{{DEMO_PASSWORD_HASH}}', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Naga Srinivas Bollapalli"}', now(), now(), '', '', '', '', false, false),
('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'stockloop5@demo.com', '{{DEMO_PASSWORD_HASH}}', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Lakshmi Prasanna Yarlagadda"}', now(), now(), '', '', '', '', false, false),
('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'stockloop6@demo.com', '{{DEMO_PASSWORD_HASH}}', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Venkata Ramana Chilukuri"}', now(), now(), '', '', '', '', false, false),
('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000010', 'authenticated', 'authenticated', 'stockloop7@demo.com', '{{DEMO_PASSWORD_HASH}}', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Siva Prasad Nimmagadda"}', now(), now(), '', '', '', '', false, false),
('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000011', 'authenticated', 'authenticated', 'stockloop8@demo.com', '{{DEMO_PASSWORD_HASH}}', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Kavitha Vemuri"}', now(), now(), '', '', '', '', false, false),
('00000000-0000-0000-0000-000000000000', 'd0000000-0000-4000-8000-000000000012', 'authenticated', 'authenticated', 'stockloop9@demo.com', '{{DEMO_PASSWORD_HASH}}', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Bhaskar Rao Tummala"}', now(), now(), '', '', '', '', false, false)
on conflict (id) do nothing;

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at) values
('d0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', '{"sub":"d0000000-0000-4000-8000-000000000001","email":"stockloop1@demo.com","email_verified":true,"phone_verified":false}', 'email', now(), now(), now()),
('d0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002', '{"sub":"d0000000-0000-4000-8000-000000000002","email":"stockloop2@demo.com","email_verified":true,"phone_verified":false}', 'email', now(), now(), now()),
('d0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000003', '{"sub":"d0000000-0000-4000-8000-000000000003","email":"stockloop3@demo.com","email_verified":true,"phone_verified":false}', 'email', now(), now(), now()),
('d0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000004', '{"sub":"d0000000-0000-4000-8000-000000000004","email":"stockloop4@demo.com","email_verified":true,"phone_verified":false}', 'email', now(), now(), now()),
('d0000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000005', '{"sub":"d0000000-0000-4000-8000-000000000005","email":"stockloop5@demo.com","email_verified":true,"phone_verified":false}', 'email', now(), now(), now()),
('d0000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000006', '{"sub":"d0000000-0000-4000-8000-000000000006","email":"stockloop6@demo.com","email_verified":true,"phone_verified":false}', 'email', now(), now(), now()),
('d0000000-0000-4000-8000-000000000010', 'd0000000-0000-4000-8000-000000000010', '{"sub":"d0000000-0000-4000-8000-000000000010","email":"stockloop7@demo.com","email_verified":true,"phone_verified":false}', 'email', now(), now(), now()),
('d0000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000011', '{"sub":"d0000000-0000-4000-8000-000000000011","email":"stockloop8@demo.com","email_verified":true,"phone_verified":false}', 'email', now(), now(), now()),
('d0000000-0000-4000-8000-000000000012', 'd0000000-0000-4000-8000-000000000012', '{"sub":"d0000000-0000-4000-8000-000000000012","email":"stockloop9@demo.com","email_verified":true,"phone_verified":false}', 'email', now(), now(), now())
on conflict do nothing;

insert into public.shops (id, name, area_id, business_type, is_demo) values
('e0000000-0000-4000-8000-000000000001', 'Sri Lakshmi Kirana & General', 'a0000000-0000-4000-8000-000000000002', 'grocery', true),
('e0000000-0000-4000-8000-000000000002', 'Venkateswara Provision Stores', 'a0000000-0000-4000-8000-000000000002', 'grocery', true),
('e0000000-0000-4000-8000-000000000003', 'Annapurna Wholesale Packaging', 'a0000000-0000-4000-8000-000000000002', 'packaging_supplier', true),
('e0000000-0000-4000-8000-000000000004', 'Sai Ram Kirana Stores', 'a0000000-0000-4000-8000-000000000001', 'grocery', true),
('e0000000-0000-4000-8000-000000000005', 'Durga Bhavani General Stores', 'a0000000-0000-4000-8000-000000000001', 'grocery', true),
('e0000000-0000-4000-8000-000000000006', 'Sri Krishna Sweets & Bakery', 'a0000000-0000-4000-8000-000000000001', 'bakery', true),
('e0000000-0000-4000-8000-000000000010', 'Mothadaka Village Kirana', 'a0000000-0000-4000-8000-000000000004', 'grocery', true),
('e0000000-0000-4000-8000-000000000011', 'Sri Rama General Stores', 'a0000000-0000-4000-8000-000000000004', 'grocery', true),
('e0000000-0000-4000-8000-000000000012', 'Amaravati Road Tea Stall & Snacks', 'a0000000-0000-4000-8000-000000000004', 'cafe_restaurant', true)
on conflict (id) do nothing;

insert into public.shop_members (shop_id, user_id, role) values
('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'owner'),
('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002', 'owner'),
('e0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000003', 'owner'),
('e0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000004', 'owner'),
('e0000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000005', 'owner'),
('e0000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000006', 'owner'),
('e0000000-0000-4000-8000-000000000010', 'd0000000-0000-4000-8000-000000000010', 'owner'),
('e0000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000011', 'owner'),
('e0000000-0000-4000-8000-000000000012', 'd0000000-0000-4000-8000-000000000012', 'owner')
on conflict do nothing;

insert into public.profiles (user_id, full_name, phone, email, terms_accepted_at) values
('d0000000-0000-4000-8000-000000000001', 'Ravi Teja Kondapalli', '+919000000101', 'stockloop1@demo.com', now()),
('d0000000-0000-4000-8000-000000000002', 'Padmavathi Gudivada', '+919000000102', 'stockloop2@demo.com', now()),
('d0000000-0000-4000-8000-000000000003', 'Shaik Mastan Vali', '+919000000103', 'stockloop3@demo.com', now()),
('d0000000-0000-4000-8000-000000000004', 'Naga Srinivas Bollapalli', '+919000000104', 'stockloop4@demo.com', now()),
('d0000000-0000-4000-8000-000000000005', 'Lakshmi Prasanna Yarlagadda', '+919000000105', 'stockloop5@demo.com', now()),
('d0000000-0000-4000-8000-000000000006', 'Venkata Ramana Chilukuri', '+919000000106', 'stockloop6@demo.com', now()),
('d0000000-0000-4000-8000-000000000010', 'Siva Prasad Nimmagadda', '+919000000107', 'stockloop7@demo.com', now()),
('d0000000-0000-4000-8000-000000000011', 'Kavitha Vemuri', '+919000000108', 'stockloop8@demo.com', now()),
('d0000000-0000-4000-8000-000000000012', 'Bhaskar Rao Tummala', '+919000000109', 'stockloop9@demo.com', now())
on conflict (user_id) do nothing;

insert into public.shop_contacts (shop_id, pickup_address, phone) values
('e0000000-0000-4000-8000-000000000001', 'D.No 4-12-6, Main Road, Arundelpet, Guntur 522002', '+919000000101'),
('e0000000-0000-4000-8000-000000000002', 'D.No 9-3-21, Lakshmipuram Main Road, Guntur 522007', '+919000000102'),
('e0000000-0000-4000-8000-000000000003', 'Shop 7, Old Market Complex, Kothapet, Guntur 522001', '+919000000103'),
('e0000000-0000-4000-8000-000000000004', 'D.No 2-45, Palnadu Road, near RTC Bus Stand, Narasaraopet 522601', '+919000000104'),
('e0000000-0000-4000-8000-000000000005', 'D.No 11-8-3, Sattenapalli Road, Narasaraopet 522601', '+919000000105'),
('e0000000-0000-4000-8000-000000000006', 'Shop 3, Gandhi Bazaar, Narasaraopet 522601', '+919000000106'),
('e0000000-0000-4000-8000-000000000010', 'Main Road, near Panchayat Office, Mothadaka, Tadikonda Mandal 522236', '+919000000107'),
('e0000000-0000-4000-8000-000000000011', 'Ramalayam Street, Mothadaka, Tadikonda Mandal 522236', '+919000000108'),
('e0000000-0000-4000-8000-000000000012', 'Amaravati Road junction, Mothadaka, Tadikonda Mandal 522236', '+919000000109')
on conflict (shop_id) do nothing;

insert into public.listings (shop_id, area_id, name, category, condition, unit, price_per_unit, quantity_on_hand, pickup_window, notes)
select v.shop_id::uuid, v.area_id::uuid, v.name, v.category, v.condition::public.item_condition, v.unit, v.price_per_unit, v.quantity_on_hand, v.pickup_window, v.notes from (values
('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Sona Masoori rice (25 kg bag)', 'staples', 'new', 'bag', 1494, 20, 'Today 4 pm – 8 pm', 'New crop. Sealed bags.'),
('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Toor dal', 'staples', 'new', 'kg', 153, 64, 'Daily 9 am – 9 pm', 'Loose, cleaned.'),
('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Sunflower oil (1 L pouch)', 'oils', 'new', 'pouch', 148, 86, 'Tomorrow 8 am – 12 pm', 'Box of 10 pouches also available.'),
('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Guntur red chilli powder', 'spices', 'new', 'kg', 299, 33, 'Weekdays 10 am – 6 pm', 'Fresh ground this week.'),
('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Sugar', 'staples', 'new', 'kg', 45, 120, 'Today 10 am – 1 pm', 'Sold by the kg, can pack in 1 kg covers.'),
('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Bath soap (pack of 4)', 'personal_care', 'new', 'pack', 140, 32, 'Today 4 pm – 8 pm', null),
('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Detergent powder (1 kg)', 'cleaning', 'new', 'packet', 118, 44, 'Daily 9 am – 9 pm', null),
('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Tea powder (1 kg)', 'beverages', 'new', 'kg', 456, 22, 'Tomorrow 8 am – 12 pm', null),
('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Urad dal (whole)', 'staples', 'new', 'kg', 143, 34, 'Daily 9 am – 9 pm', 'For idli and dosa batter.'),
('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Wheat atta (10 kg bag)', 'staples', 'new', 'bag', 489, 20, 'Tomorrow 8 am – 12 pm', null),
('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Groundnut oil (1 L)', 'oils', 'new', 'litre', 184, 53, 'Weekdays 10 am – 6 pm', null),
('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Dry red chillies (Teja)', 'spices', 'new', 'kg', 232, 40, 'Today 10 am – 1 pm', null),
('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Tamarind (seedless)', 'spices', 'new', 'kg', 172, 24, 'Today 4 pm – 8 pm', null),
('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Glucose biscuits (carton of 48)', 'snacks', 'new', 'carton', 230, 16, 'Daily 9 am – 9 pm', null),
('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Shampoo sachets (strip of 16)', 'personal_care', 'new', 'strip', 32, 66, 'Tomorrow 8 am – 12 pm', null),
('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Jaggery (bellam)', 'staples', 'new', 'kg', 71, 33, 'Weekdays 10 am – 6 pm', null),
('e0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'Carry covers, medium (1 kg)', 'packaging', 'new', 'kg', 188, 26, 'Tomorrow 8 am – 12 pm', null),
('e0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'Sweet boxes, 1/2 kg (pack of 100)', 'packaging', 'new', 'pack', 663, 17, 'Weekdays 10 am – 6 pm', null),
('e0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'Paper plates (pack of 100)', 'disposables', 'new', 'pack', 91, 30, 'Today 10 am – 1 pm', null),
('e0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'Paper tea cups (pack of 100)', 'disposables', 'new', 'pack', 69, 42, 'Today 4 pm – 8 pm', null),
('e0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'Iodised salt (1 kg)', 'ingredients', 'new', 'packet', 24, 104, 'Daily 9 am – 9 pm', null),
('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'BPT raw rice (26 kg bag)', 'staples', 'new', 'bag', 1145, 18, 'Weekdays 10 am – 6 pm', null),
('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Moong dal', 'staples', 'new', 'kg', 128, 35, 'Today 10 am – 1 pm', null),
('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Sunflower oil (1 L pouch)', 'oils', 'new', 'pouch', 152, 82, 'Today 4 pm – 8 pm', 'Box of 10 pouches also available.'),
('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Turmeric powder', 'spices', 'new', 'kg', 204, 22, 'Daily 9 am – 9 pm', null),
('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Mustard seeds', 'spices', 'new', 'kg', 118, 21, 'Tomorrow 8 am – 12 pm', null),
('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Detergent powder (1 kg)', 'cleaning', 'new', 'packet', 118, 48, 'Weekdays 10 am – 6 pm', null),
('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Dishwash bars (pack of 3)', 'cleaning', 'new', 'pack', 44, 50, 'Today 10 am – 1 pm', null),
('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Glucose biscuits (carton of 48)', 'snacks', 'new', 'carton', 235, 14, 'Today 4 pm – 8 pm', null),
('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Toor dal', 'staples', 'new', 'kg', 164, 60, 'Today 10 am – 1 pm', 'Loose, cleaned.'),
('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Bombay rava', 'staples', 'new', 'kg', 51, 42, 'Today 4 pm – 8 pm', null),
('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Atukulu (poha)', 'staples', 'new', 'kg', 59, 34, 'Daily 9 am – 9 pm', null),
('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Groundnut oil (1 L)', 'oils', 'new', 'litre', 196, 51, 'Tomorrow 8 am – 12 pm', null),
('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Jeera (cumin)', 'spices', 'new', 'kg', 412, 18, 'Weekdays 10 am – 6 pm', null),
('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Tea powder (1 kg)', 'beverages', 'new', 'kg', 475, 16, 'Today 10 am – 1 pm', null),
('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Bath soap (pack of 4)', 'personal_care', 'new', 'pack', 146, 32, 'Today 4 pm – 8 pm', null),
('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Spicy mixture (1 kg)', 'snacks', 'new', 'kg', 206, 19, 'Daily 9 am – 9 pm', 'Made fresh, best within 2 weeks.'),
('e0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001', 'Milk bread (400 g)', 'snacks', 'new', 'loaf', 41, 27, 'Today 4 pm – 8 pm', 'Baked this morning. Sell by tomorrow.'),
('e0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001', 'Rusk (1 kg)', 'snacks', 'new', 'kg', 154, 16, 'Daily 9 am – 9 pm', null),
('e0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001', 'Groundnut chikki (box of 24)', 'snacks', 'new', 'box', 178, 16, 'Tomorrow 8 am – 12 pm', null),
('e0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001', 'Sweet boxes, 1/2 kg (pack of 100)', 'packaging', 'new', 'pack', 663, 17, 'Weekdays 10 am – 6 pm', null),
('e0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000004', 'BPT raw rice (26 kg bag)', 'staples', 'new', 'bag', 1215, 10, 'Today 10 am – 1 pm', null),
('e0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000004', 'Toor dal', 'staples', 'new', 'kg', 153, 62, 'Today 4 pm – 8 pm', 'Loose, cleaned.'),
('e0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000004', 'Sunflower oil (1 L pouch)', 'oils', 'new', 'pouch', 148, 84, 'Daily 9 am – 9 pm', 'Box of 10 pouches also available.'),
('e0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000004', 'Guntur red chilli powder', 'spices', 'new', 'kg', 299, 31, 'Tomorrow 8 am – 12 pm', 'Fresh ground this week.'),
('e0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000004', 'Sugar', 'staples', 'new', 'kg', 45, 128, 'Weekdays 10 am – 6 pm', 'Sold by the kg, can pack in 1 kg covers.'),
('e0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000004', 'Bath soap (pack of 4)', 'personal_care', 'new', 'pack', 140, 30, 'Today 10 am – 1 pm', null),
('e0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000004', 'Glucose biscuits (carton of 48)', 'snacks', 'new', 'carton', 242, 14, 'Today 4 pm – 8 pm', null),
('e0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000004', 'Soda bottles (crate of 24)', 'beverages', 'new', 'crate', 233, 12, 'Daily 9 am – 9 pm', null),
('e0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000004', 'Moong dal', 'staples', 'new', 'kg', 129, 37, 'Today 4 pm – 8 pm', null),
('e0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000004', 'Atukulu (poha)', 'staples', 'new', 'kg', 60, 34, 'Daily 9 am – 9 pm', null),
('e0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000004', 'Groundnut oil (1 L)', 'oils', 'new', 'litre', 184, 51, 'Tomorrow 8 am – 12 pm', null),
('e0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000004', 'Mustard seeds', 'spices', 'new', 'kg', 119, 23, 'Weekdays 10 am – 6 pm', null),
('e0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000004', 'Tea powder (1 kg)', 'beverages', 'new', 'kg', 489, 16, 'Today 10 am – 1 pm', null),
('e0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000004', 'Detergent powder (1 kg)', 'cleaning', 'new', 'packet', 113, 42, 'Today 4 pm – 8 pm', null),
('e0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000004', 'Shampoo sachets (strip of 16)', 'personal_care', 'new', 'strip', 32, 64, 'Daily 9 am – 9 pm', null),
('e0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000004', 'Iodised salt (1 kg)', 'ingredients', 'new', 'packet', 25, 106, 'Tomorrow 8 am – 12 pm', null),
('e0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000004', 'Spicy mixture (1 kg)', 'snacks', 'new', 'kg', 208, 19, 'Daily 9 am – 9 pm', 'Made fresh, best within 2 weeks.'),
('e0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000004', 'Groundnut chikki (box of 24)', 'snacks', 'new', 'box', 184, 16, 'Tomorrow 8 am – 12 pm', null),
('e0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000004', 'Paper tea cups (pack of 100)', 'disposables', 'new', 'pack', 67, 48, 'Weekdays 10 am – 6 pm', null)
) as v(shop_id, area_id, name, category, condition, unit, price_per_unit, quantity_on_hand, pickup_window, notes)
where not exists (select 1 from public.listings l where l.shop_id = v.shop_id::uuid);

insert into public.stock_requests (shop_id, area_id, item_name, category, quantity, unit, needed_by)
select v.shop_id::uuid, v.area_id::uuid, v.item_name, v.category, v.quantity, v.unit, v.needed_by from (values
('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Urad dal (whole)', 'staples', 20, 'kg', now() + interval '4 days'),
('e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'Paper tea cups', 'disposables', 10, 'pack', now() + interval '3 days'),
('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Sunflower oil (1 L pouch)', 'oils', 30, 'pouch', now() + interval '2 days'),
('e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Sona Masoori rice (25 kg bag)', 'staples', 5, 'bag', now() + interval '5 days'),
('e0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'Tea powder (1 kg)', 'beverages', 6, 'kg', now() + interval '7 days'),
('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Guntur red chilli powder', 'spices', 10, 'kg', now() + interval '3 days'),
('e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Floor cleaner (5 L can)', 'cleaning', 4, 'can', now() + interval '6 days'),
('e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'Sugar', 'staples', 50, 'kg', now() + interval '2 days'),
('e0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001', 'Maida (50 kg bag)', 'ingredients', 2, 'bag', now() + interval '4 days'),
('e0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001', 'Cow ghee (500 ml)', 'oils', 10, 'jar', now() + interval '5 days'),
('e0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000004', 'Wheat atta (10 kg bag)', 'staples', 6, 'bag', now() + interval '5 days'),
('e0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000004', 'Groundnut chikki (box of 24)', 'snacks', 4, 'box', now() + interval '3 days'),
('e0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000004', 'Tea powder (1 kg)', 'beverages', 5, 'kg', now() + interval '2 days'),
('e0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000004', 'Sugar', 'staples', 25, 'kg', now() + interval '3 days')
) as v(shop_id, area_id, item_name, category, quantity, unit, needed_by)
where not exists (select 1 from public.stock_requests r where r.shop_id = v.shop_id::uuid);

commit;
