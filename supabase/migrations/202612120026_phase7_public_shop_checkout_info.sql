-- Phase 7: public checkout info + search_path hardening for Phase 7 order RPCs.
--
-- Adds a narrow public RPC for checkout/shop configuration (fulfillment methods,
-- status/expiry) so guests can see only configured fulfillment options without
-- direct table access. Also hardens Phase 7 function search_path to empty string;
-- all object references in those functions are already schema-qualified.

create or replace function public.get_public_shop_checkout_info(p_slug text)
returns table (
  name text,
  slug text,
  status text,
  is_expired boolean,
  fulfillment_methods jsonb
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    s.name,
    s.slug,
    s.status,
    (
      sa.trial_started_at is not null
      and sa.trial_started_at + interval '30 days' <= pg_catalog.now()
    ) as is_expired,
    coalesce(s.fulfillment_methods, '{"delivery": false, "collection": false}'::jsonb) as fulfillment_methods
  from public.shops as s
  join public.seller_accounts as sa
    on sa.id = s.seller_account_id
  where s.slug = p_slug
    and s.status in ('published', 'unlisted', 'temporarily_closed')
  limit 1;
$function$;

revoke execute on function public.get_public_shop_checkout_info(text) from public;
grant execute on function public.get_public_shop_checkout_info(text) to anon;
grant execute on function public.get_public_shop_checkout_info(text) to authenticated;

-- Harden search_path on Phase 7 RPCs (bodies already use schema-qualified refs).
alter function public.create_order(text, text, text, text, text, jsonb, jsonb, boolean)
  set search_path = '';
alter function public.get_order_by_reference(text)
  set search_path = '';
alter function public.normalize_whatsapp_number(text)
  set search_path = '';
