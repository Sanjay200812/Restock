-- A unit must be a word ("pack", "kg", "pack of 5"), never just a number.
-- A number-only unit made quantities read like "1 5 Condoms" for both shops.

-- Old rows where a pack size was typed as the unit: "5" becomes "pack of 5".
update public.listings set unit = 'pack of ' || btrim(unit) where unit !~ '[[:alpha:]]';
update public.stock_requests set unit = 'pack of ' || btrim(unit) where unit !~ '[[:alpha:]]';
update public.deals set unit = 'pack of ' || btrim(unit) where unit !~ '[[:alpha:]]';
update public.deals set offered_unit = 'pack of ' || btrim(offered_unit)
  where offered_unit is not null and offered_unit !~ '[[:alpha:]]';

alter table public.listings drop constraint if exists listings_unit_is_word;
alter table public.listings add constraint listings_unit_is_word check (unit ~ '^\s*[[:alpha:]]');
alter table public.stock_requests drop constraint if exists stock_requests_unit_is_word;
alter table public.stock_requests add constraint stock_requests_unit_is_word check (unit ~ '^\s*[[:alpha:]]');
