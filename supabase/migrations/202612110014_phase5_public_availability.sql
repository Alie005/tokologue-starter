-- Phase 5 Task 6: Customer-safe public availability.
--
-- Mirrors the Phase 4 public catalogue visibility rules exactly: the shop
-- must be published and the product must be published. Only tracked items
-- produce a row, so untracked products never appear as zero or out of
-- stock. The exact quantity is returned only when the seller opted in via
-- show_stock_to_customers; otherwise only the availability boolean is
-- exposed. No tracking flags, events, reasons, or actor data are returned.

create or replace function public.list_public_availability(
  p_shop_slug text
)
returns table (
  product_id uuid,
  variant_id uuid,
  is_available boolean,
  quantity_on_hand integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  select
    product.id,
    item.variant_id,
    item.quantity_on_hand > 0,
    case when item.show_stock_to_customers then item.quantity_on_hand else null end
  from public.products as product
  join public.shops as shop
    on shop.id = product.shop_id
   and shop.slug = p_shop_slug
   and shop.status = 'published'
  join public.inventory_items as item
    on item.product_id = product.id
   and item.is_tracked
  left join public.product_variants as variant
    on variant.id = item.variant_id
   and variant.is_active
  where product.status = 'published'
    and product.deleted_at is null
    and (item.variant_id is null or variant.id is not null);
end;
$$;

revoke execute on function public.list_public_availability(text) from public;
grant execute on function public.list_public_availability(text) to anon;
grant execute on function public.list_public_availability(text) to authenticated;
