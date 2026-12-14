-- Phase 8/9 corrections: seller-account-wide order lists/counts,
-- normalized WhatsApp search, product-title search, and seller
-- cancellation on behalf of a customer from 'pending'.
--
-- - list_seller_orders keeps its signature but now matches WhatsApp
--   searches against the Phase 7 normalization (07.../01.../+254.../254...
--   and other supported E.164 forms all resolve to the stored number),
--   and also matches ordered product titles. Search digits substring
--   matching remains as a fallback for partial numbers.
-- - list_seller_orders_all / get_seller_order_counts_all resolve scope
--   from the authenticated caller's shop memberships only. A non-null
--   p_shop_id must be one of those shops or the call is denied.
-- - cancel_order now also accepts 'pending' (previously rejected in
--   favour of reject_order). It remains the single direct-cancellation
--   path used for "Cancel on behalf of customer": required reason,
--   seller-actor history row, and restore_order_stock (which restores
--   only previously deducted quantities, exactly once). It already
--   accepted 'cancellation_requested', resolving a customer's pending
--   request directly into one consistent Cancelled state.

-- ---------------------------------------------------------------------------
-- Shop-scoped seller order list (normalized WhatsApp + product search)
-- ---------------------------------------------------------------------------
create or replace function public.list_seller_orders(
  p_shop_id uuid,
  p_status text default null,
  p_fulfillment_method text default null,
  p_search text default null,
  p_submitted_from timestamptz default null,
  p_submitted_to timestamptz default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  order_id uuid,
  order_reference text,
  shop_id uuid,
  shop_name text,
  customer_name text,
  customer_whatsapp text,
  fulfillment_method text,
  status text,
  subtotal_minor bigint,
  delivery_fee_minor bigint,
  total_minor bigint,
  item_count integer,
  submitted_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_search text := pg_catalog.btrim(coalesce(p_search, ''));
  v_digits text := pg_catalog.regexp_replace(coalesce(p_search, ''), '\D', '', 'g');
  v_normalized text := public.normalize_whatsapp_number(coalesce(p_search, ''));
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_actor is null then
    raise exception 'Authentication is required to list orders.'
      using errcode = '42501';
  end if;
  if not public.is_shop_member(p_shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;
  if p_status is not null and p_status not in (
    'pending', 'accepted', 'rejected', 'processing',
    'ready_for_collection', 'out_for_delivery', 'completed',
    'cancelled', 'cancellation_requested'
  ) then
    raise exception 'Invalid order status filter.' using errcode = '22023';
  end if;
  if p_fulfillment_method is not null and p_fulfillment_method not in ('delivery', 'collection') then
    raise exception 'Invalid fulfillment method filter.' using errcode = '22023';
  end if;

  return query
  select
    o.id as order_id,
    o.order_reference,
    o.shop_id,
    s.name as shop_name,
    o.customer_name,
    o.customer_whatsapp,
    o.fulfillment_method,
    o.status,
    o.subtotal_minor,
    o.delivery_fee_minor,
    o.total_minor,
    (
      select pg_catalog.count(*)::integer
      from public.order_items as oi
      where oi.order_id = o.id
    ) as item_count,
    o.submitted_at,
    pg_catalog.count(*) over () as total_count
  from public.orders as o
  join public.shops as s on s.id = o.shop_id
  where o.shop_id = p_shop_id
    and (p_status is null or o.status = p_status)
    and (p_fulfillment_method is null or o.fulfillment_method = p_fulfillment_method)
    and (p_submitted_from is null or o.submitted_at >= p_submitted_from)
    and (p_submitted_to is null or o.submitted_at < p_submitted_to)
    and (
      v_search = ''
      or position(
           pg_catalog.lower(v_search) in pg_catalog.lower(o.order_reference)
         ) > 0
      or position(
           pg_catalog.lower(v_search) in pg_catalog.lower(o.customer_name)
         ) > 0
      or (v_normalized is not null and o.customer_whatsapp = v_normalized)
      or (v_digits <> '' and position(
           v_digits in pg_catalog.replace(o.customer_whatsapp, '+', '')
         ) > 0)
      or exists (
        select 1
        from public.order_items as oi2
        where oi2.order_id = o.id
          and position(
                pg_catalog.lower(v_search) in pg_catalog.lower(oi2.product_title)
              ) > 0
      )
    )
  order by o.submitted_at desc, o.id desc
  limit v_limit
  offset v_offset;
end;
$$;

revoke execute on function public.list_seller_orders(uuid, text, text, text, timestamptz, timestamptz, integer, integer) from public;
revoke execute on function public.list_seller_orders(uuid, text, text, text, timestamptz, timestamptz, integer, integer) from anon;
grant execute on function public.list_seller_orders(uuid, text, text, text, timestamptz, timestamptz, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Seller-account-wide order list: all shops the caller manages, optionally
-- narrowed to one of those shops. Scope comes only from membership.
-- ---------------------------------------------------------------------------
create or replace function public.list_seller_orders_all(
  p_shop_id uuid default null,
  p_status text default null,
  p_fulfillment_method text default null,
  p_search text default null,
  p_submitted_from timestamptz default null,
  p_submitted_to timestamptz default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  order_id uuid,
  order_reference text,
  shop_id uuid,
  shop_name text,
  customer_name text,
  customer_whatsapp text,
  fulfillment_method text,
  status text,
  subtotal_minor bigint,
  delivery_fee_minor bigint,
  total_minor bigint,
  item_count integer,
  submitted_at timestamptz,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_search text := pg_catalog.btrim(coalesce(p_search, ''));
  v_digits text := pg_catalog.regexp_replace(coalesce(p_search, ''), '\D', '', 'g');
  v_normalized text := public.normalize_whatsapp_number(coalesce(p_search, ''));
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_actor is null then
    raise exception 'Authentication is required to list orders.'
      using errcode = '42501';
  end if;
  if p_shop_id is not null and not public.is_shop_member(p_shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;
  if p_status is not null and p_status not in (
    'pending', 'accepted', 'rejected', 'processing',
    'ready_for_collection', 'out_for_delivery', 'completed',
    'cancelled', 'cancellation_requested'
  ) then
    raise exception 'Invalid order status filter.' using errcode = '22023';
  end if;
  if p_fulfillment_method is not null and p_fulfillment_method not in ('delivery', 'collection') then
    raise exception 'Invalid fulfillment method filter.' using errcode = '22023';
  end if;

  return query
  select
    o.id as order_id,
    o.order_reference,
    o.shop_id,
    s.name as shop_name,
    o.customer_name,
    o.customer_whatsapp,
    o.fulfillment_method,
    o.status,
    o.subtotal_minor,
    o.delivery_fee_minor,
    o.total_minor,
    (
      select pg_catalog.count(*)::integer
      from public.order_items as oi
      where oi.order_id = o.id
    ) as item_count,
    o.submitted_at,
    pg_catalog.count(*) over () as total_count
  from public.orders as o
  join public.shops as s on s.id = o.shop_id
  where public.is_shop_member(o.shop_id)
    and (p_shop_id is null or o.shop_id = p_shop_id)
    and (p_status is null or o.status = p_status)
    and (p_fulfillment_method is null or o.fulfillment_method = p_fulfillment_method)
    and (p_submitted_from is null or o.submitted_at >= p_submitted_from)
    and (p_submitted_to is null or o.submitted_at < p_submitted_to)
    and (
      v_search = ''
      or position(
           pg_catalog.lower(v_search) in pg_catalog.lower(o.order_reference)
         ) > 0
      or position(
           pg_catalog.lower(v_search) in pg_catalog.lower(o.customer_name)
         ) > 0
      or (v_normalized is not null and o.customer_whatsapp = v_normalized)
      or (v_digits <> '' and position(
           v_digits in pg_catalog.replace(o.customer_whatsapp, '+', '')
         ) > 0)
      or exists (
        select 1
        from public.order_items as oi2
        where oi2.order_id = o.id
          and position(
                pg_catalog.lower(v_search) in pg_catalog.lower(oi2.product_title)
              ) > 0
      )
    )
  order by o.submitted_at desc, o.id desc
  limit v_limit
  offset v_offset;
end;
$$;

revoke execute on function public.list_seller_orders_all(uuid, text, text, text, timestamptz, timestamptz, integer, integer) from public;
revoke execute on function public.list_seller_orders_all(uuid, text, text, text, timestamptz, timestamptz, integer, integer) from anon;
grant execute on function public.list_seller_orders_all(uuid, text, text, text, timestamptz, timestamptz, integer, integer) to authenticated;

-- Seller-account-wide per-status counts (optionally one shop).
create or replace function public.get_seller_order_counts_all(p_shop_id uuid default null)
returns table (
  status text,
  order_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication is required to list orders.'
      using errcode = '42501';
  end if;
  if p_shop_id is not null and not public.is_shop_member(p_shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;

  return query
  select o.status, pg_catalog.count(*)
  from public.orders as o
  where public.is_shop_member(o.shop_id)
    and (p_shop_id is null or o.shop_id = p_shop_id)
  group by o.status
  order by o.status;
end;
$$;

revoke execute on function public.get_seller_order_counts_all(uuid) from public;
revoke execute on function public.get_seller_order_counts_all(uuid) from anon;
grant execute on function public.get_seller_order_counts_all(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- cancel_order: also accepts 'pending' so a seller can cancel on behalf of
-- a customer. Everything else is unchanged from Phase 8: required reason,
-- seller-actor history, restore_order_stock (previously deducted only).
-- ---------------------------------------------------------------------------
create or replace function public.cancel_order(p_order_id uuid, p_reason text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_order public.orders;
  v_previous text;
begin
  if v_actor is null then
    raise exception 'Authentication is required to cancel an order.'
      using errcode = '42501';
  end if;
  if pg_catalog.length(v_reason) = 0 then
    raise exception 'A cancellation reason is required.' using errcode = '22023';
  end if;
  if pg_catalog.length(v_reason) > 500 then
    raise exception 'The cancellation reason must be at most 500 characters.'
      using errcode = '22023';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order was not found.' using errcode = 'P0002';
  end if;
  if not public.is_shop_member(v_order.shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;
  if v_order.status not in (
    'pending', 'accepted', 'processing',
    'ready_for_collection', 'out_for_delivery', 'cancellation_requested'
  ) then
    raise exception 'This order can no longer be cancelled. Its status is %.', v_order.status
      using errcode = 'P0001';
  end if;

  v_previous := v_order.status;

  perform public.restore_order_stock(v_order.id);

  update public.orders as o
  set status = 'cancelled',
      cancelled_at = pg_catalog.now(),
      cancellation_return_status = null,
      cancellation_requested_at = null
  where o.id = v_order.id
  returning o.* into v_order;

  perform public.record_order_status_history(
    v_order.id, v_order.shop_id, v_previous, 'cancelled', v_actor, v_reason
  );

  return v_order;
end;
$$;

revoke execute on function public.cancel_order(uuid, text) from public;
revoke execute on function public.cancel_order(uuid, text) from anon;
grant execute on function public.cancel_order(uuid, text) to authenticated;
