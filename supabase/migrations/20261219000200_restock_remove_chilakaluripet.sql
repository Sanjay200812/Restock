-- StockLoop now serves Guntur, Narasaraopet and Mothadaka. Remove the Chilakaluripet
-- area if nothing uses it any more (never deletes a shop, listing, request or deal).
delete from public.areas a
 where a.id = 'a0000000-0000-4000-8000-000000000003'
   and not exists (select 1 from public.shops where area_id = a.id)
   and not exists (select 1 from public.listings where area_id = a.id)
   and not exists (select 1 from public.stock_requests where area_id = a.id)
   and not exists (select 1 from public.deals where area_id = a.id);
