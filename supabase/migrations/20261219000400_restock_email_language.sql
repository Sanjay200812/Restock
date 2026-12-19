-- Order emails in each shop's chosen language.
--
-- The app keeps the language a person picked (English, Telugu or Hindi) in their
-- Supabase user details (raw_user_meta_data.lang). The email server now gets it for
-- the buyer and the seller, so each email goes out in its reader's language.
-- Everything else about deal_email_info is unchanged.

drop function if exists public.deal_email_info(uuid, uuid);

create function public.deal_email_info(p_deal_id uuid, p_user_id uuid)
returns table (
  deal_id uuid,
  kind text,
  status text,
  cancel_reason text,
  item_name text,
  quantity numeric,
  unit text,
  total_price numeric,
  offered_item_name text,
  offered_quantity numeric,
  offered_unit text,
  buyer_shop text,
  buyer_email text,
  buyer_phone text,
  seller_shop text,
  seller_email text,
  seller_phone text,
  seller_address text,
  pickup_code text,
  buyer_lang text,
  seller_lang text
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.kind::text, d.status::text, d.cancel_reason::text, d.item_name, d.quantity::numeric, d.unit,
         d.total_price::numeric, d.offered_item_name, d.offered_quantity::numeric, d.offered_unit,
         bs.name, bu.email::text, bc.phone,
         ss.name, su.email::text, sc.phone, sc.pickup_address,
         pc.code,
         bu.lang, su.lang
    from public.deals d
    join public.shops bs on bs.id = d.buyer_shop_id
    join public.shops ss on ss.id = d.seller_shop_id
    left join public.shop_contacts bc on bc.shop_id = d.buyer_shop_id
    left join public.shop_contacts sc on sc.shop_id = d.seller_shop_id
    left join lateral (
      select u.email, u.raw_user_meta_data ->> 'lang' as lang
        from public.shop_members m join auth.users u on u.id = m.user_id
       where m.shop_id = d.buyer_shop_id order by (m.role = 'owner') desc, m.created_at limit 1
    ) bu on true
    left join lateral (
      select u.email, u.raw_user_meta_data ->> 'lang' as lang
        from public.shop_members m join auth.users u on u.id = m.user_id
       where m.shop_id = d.seller_shop_id order by (m.role = 'owner') desc, m.created_at limit 1
    ) su on true
    left join public.deal_pickup_codes pc on pc.deal_id = d.id
   where d.id = p_deal_id
     and exists (
       select 1 from public.shop_members m
        where m.user_id = p_user_id and m.shop_id in (d.buyer_shop_id, d.seller_shop_id)
     );
$$;

revoke execute on function public.deal_email_info(uuid, uuid) from public, anon, authenticated;
grant execute on function public.deal_email_info(uuid, uuid) to service_role;
