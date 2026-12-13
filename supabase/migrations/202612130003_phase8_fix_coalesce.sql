-- Phase 8 follow-up: unqualify COALESCE in the order RPCs.
--
-- COALESCE is special syntax and cannot be schema-qualified; the form in
-- 202612130001_phase8_order_management.sql fails at first execution with
-- SQLSTATE 42883. This migration replaces the affected functions with
-- identical bodies using unqualified coalesce (resolved through the
-- implicit pg_catalog search path). No behaviour change.

-- Phase 8 order operations
--
-- Every seller operation runs as SECURITY DEFINER with an empty search_path,
-- re-checks shop membership against auth.uid(), locks the order row
-- FOR UPDATE, and writes its status-history row in the same transaction.
-- Client-supplied actor ids are never accepted.
-- ---------------------------------------------------------------------------

-- Internal: append one history row. Not executable by ordinary clients.
create or replace function public.record_order_status_history(
  p_order_id uuid,
  p_shop_id uuid,
  p_previous_status text,
  p_new_status text,
  p_actor_profile_id uuid,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.order_status_history (
    order_id, shop_id, previous_status, new_status,
    actor_kind, actor_profile_id, note
  ) values (
    p_order_id, p_shop_id, p_previous_status, p_new_status,
    'seller', p_actor_profile_id, p_note
  );
end;
$$;

revoke execute on function public.record_order_status_history(uuid, uuid, text, text, uuid, text) from public;
revoke execute on function public.record_order_status_history(uuid, uuid, text, text, uuid, text) from anon;
revoke execute on function public.record_order_status_history(uuid, uuid, text, text, uuid, text) from authenticated;

-- Internal: resolve each order line to its tracked inventory row using the
-- established model (variant-level row when present, otherwise the
-- product-level row), aggregate quantities per inventory item, and return
-- rows in inventory-item order so callers lock/deduct deterministically.
-- Untracked and unresolved lines are omitted (never treated as zero stock).
create or replace function public.resolve_order_inventory(p_order_id uuid)
returns table (
  inventory_item_id uuid,
  total_quantity integer,
  product_title text,
  variant_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
  with lines as (
    select
      coalesce(variant_item.id, product_item.id) as resolved_item_id,
      line.quantity as line_quantity,
      line.product_title as line_title,
      line.variant_name as line_variant_name
    from public.order_items as line
    left join public.inventory_items as variant_item
      on variant_item.variant_id = line.variant_id
    left join public.inventory_items as product_item
      on product_item.product_id = line.product_id
     and product_item.variant_id is null
    where line.order_id = p_order_id
  ),
  aggregated as (
    select
      lines.resolved_item_id,
      pg_catalog.sum(lines.line_quantity)::integer as summed_quantity,
      pg_catalog.max(lines.line_title) as any_title,
      case
        when pg_catalog.count(distinct lines.line_variant_name) = 1
        then pg_catalog.max(lines.line_variant_name)
      end as single_variant_name
    from lines
    where lines.resolved_item_id is not null
    group by lines.resolved_item_id
  )
  select
    aggregated.resolved_item_id,
    aggregated.summed_quantity,
    aggregated.any_title,
    aggregated.single_variant_name
  from aggregated
  join public.inventory_items as item
    on item.id = aggregated.resolved_item_id
  where item.is_tracked
  order by aggregated.resolved_item_id;
end;
$$;

revoke execute on function public.resolve_order_inventory(uuid) from public;
revoke execute on function public.resolve_order_inventory(uuid) from anon;
revoke execute on function public.resolve_order_inventory(uuid) from authenticated;

-- Internal: restore exactly the quantities that were deducted for this
-- order (matched by the acceptance operation references). The Phase 5
-- restoration primitive plus its unique operation_ref index make a second
-- restoration impossible to record.
create or replace function public.restore_order_stock(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  for v_row in select * from public.resolve_order_inventory(p_order_id) loop
    if exists (
      select 1
      from public.inventory_events as event
      where event.event_kind = 'order_deduction'
        and event.operation_ref = 'accept:' || p_order_id::text || ':' || v_row.inventory_item_id::text
    ) then
      perform public.apply_inventory_restoration(
        v_row.inventory_item_id,
        v_row.total_quantity,
        'cancel:' || p_order_id::text || ':' || v_row.inventory_item_id::text
      );
    end if;
  end loop;
end;
$$;

revoke execute on function public.restore_order_stock(uuid) from public;
revoke execute on function public.restore_order_stock(uuid) from anon;
revoke execute on function public.restore_order_stock(uuid) from authenticated;

-- Accept a pending order and deduct every tracked item atomically. Any
-- unavailable tracked item aborts the whole transaction: no partial
-- deduction, no events, and the order stays pending.
create or replace function public.accept_order(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_row record;
  v_available integer;
  v_label text;
begin
  if v_actor is null then
    raise exception 'Authentication is required to accept an order.'
      using errcode = '42501';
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
  if v_order.status <> 'pending' then
    raise exception 'Only a pending order can be accepted. This order is %.', v_order.status
      using errcode = 'P0001';
  end if;

  -- Pre-check in deterministic inventory-item order, locking each row.
  for v_row in select * from public.resolve_order_inventory(v_order.id) loop
    select item.quantity_on_hand into v_available
    from public.inventory_items as item
    where item.id = v_row.inventory_item_id
    for update;

    v_label := v_row.product_title
      || coalesce(' (' || v_row.variant_name || ')', '');
    if coalesce(v_available, 0) < v_row.total_quantity then
      raise exception 'Insufficient stock for %: requested %, available %. The order was not accepted and no stock was deducted.',
        v_label, v_row.total_quantity, coalesce(v_available, 0)
        using errcode = 'P0001',
          detail = pg_catalog.jsonb_build_object(
            'inventory_item_id', v_row.inventory_item_id,
            'product_title', v_row.product_title,
            'variant_name', v_row.variant_name,
            'requested_quantity', v_row.total_quantity,
            'available_quantity', coalesce(v_available, 0)
          )::text;
    end if;
  end loop;

  for v_row in select * from public.resolve_order_inventory(v_order.id) loop
    perform public.apply_inventory_deduction(
      v_row.inventory_item_id,
      v_row.total_quantity,
      'accept:' || v_order.id::text || ':' || v_row.inventory_item_id::text
    );
  end loop;

  update public.orders as o
  set status = 'accepted', accepted_at = pg_catalog.now()
  where o.id = v_order.id
  returning o.* into v_order;

  perform public.record_order_status_history(
    v_order.id, v_order.shop_id, 'pending', 'accepted', v_actor, null
  );

  return v_order;
end;
$$;

-- Reject a pending order. A reason is required and stored in history.
-- No stock has been deducted, so nothing is restored.
create or replace function public.reject_order(p_order_id uuid, p_reason text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_order public.orders;
begin
  if v_actor is null then
    raise exception 'Authentication is required to reject an order.'
      using errcode = '42501';
  end if;
  if pg_catalog.length(v_reason) = 0 then
    raise exception 'A rejection reason is required.' using errcode = '22023';
  end if;
  if pg_catalog.length(v_reason) > 500 then
    raise exception 'The rejection reason must be at most 500 characters.'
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
  if v_order.status <> 'pending' then
    raise exception 'Only a pending order can be rejected. This order is %.', v_order.status
      using errcode = 'P0001';
  end if;

  update public.orders as o
  set status = 'rejected', rejected_at = pg_catalog.now()
  where o.id = v_order.id
  returning o.* into v_order;

  perform public.record_order_status_history(
    v_order.id, v_order.shop_id, 'pending', 'rejected', v_actor, v_reason
  );

  return v_order;
end;
$$;

-- Fulfilment progress: accepted -> processing -> (ready for collection |
-- out for delivery) -> completed, with processing -> completed also
-- allowed. Fulfilment-specific states are enforced against the order's
-- fulfillment_method.
create or replace function public.transition_order_status(
  p_order_id uuid,
  p_to_status text,
  p_note text default null
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_note text := pg_catalog.btrim(coalesce(p_note, ''));
  v_order public.orders;
  v_previous text;
begin
  if v_actor is null then
    raise exception 'Authentication is required to update an order.'
      using errcode = '42501';
  end if;
  if p_to_status not in ('processing', 'ready_for_collection', 'out_for_delivery', 'completed') then
    raise exception 'This status can only be set through its dedicated workflow.'
      using errcode = '22023';
  end if;
  if pg_catalog.length(v_note) > 500 then
    raise exception 'The note must be at most 500 characters.' using errcode = '22023';
  end if;
  if v_note = '' then v_note := null; end if;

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

  if not (
    (v_order.status = 'accepted' and p_to_status = 'processing')
    or (v_order.status = 'processing'
      and p_to_status in ('ready_for_collection', 'out_for_delivery', 'completed'))
    or (v_order.status in ('ready_for_collection', 'out_for_delivery')
      and p_to_status = 'completed')
  ) then
    raise exception 'Cannot move an order from % to %.', v_order.status, p_to_status
      using errcode = 'P0001';
  end if;

  if p_to_status = 'ready_for_collection' and v_order.fulfillment_method <> 'collection' then
    raise exception 'A delivery order cannot be marked ready for collection.'
      using errcode = 'P0001';
  end if;
  if p_to_status = 'out_for_delivery' and v_order.fulfillment_method <> 'delivery' then
    raise exception 'A collection order cannot be marked out for delivery.'
      using errcode = 'P0001';
  end if;

  v_previous := v_order.status;

  update public.orders as o
  set status = p_to_status,
      processing_at = case when p_to_status = 'processing' then pg_catalog.now() else o.processing_at end,
      ready_for_collection_at = case when p_to_status = 'ready_for_collection' then pg_catalog.now() else o.ready_for_collection_at end,
      out_for_delivery_at = case when p_to_status = 'out_for_delivery' then pg_catalog.now() else o.out_for_delivery_at end,
      completed_at = case when p_to_status = 'completed' then pg_catalog.now() else o.completed_at end
  where o.id = v_order.id
  returning o.* into v_order;

  perform public.record_order_status_history(
    v_order.id, v_order.shop_id, v_previous, p_to_status, v_actor, v_note
  );

  return v_order;
end;
$$;

-- Seller-recorded customer cancellation request. Customers are guests
-- (no accounts, no public lookup until Phase 9), so the seller records a
-- request the customer made via WhatsApp/phone. While requested, the
-- order cannot be accepted or progressed until the seller resolves it.
create or replace function public.request_order_cancellation(
  p_order_id uuid,
  p_note text default null
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_note text := pg_catalog.btrim(coalesce(p_note, ''));
  v_order public.orders;
begin
  if v_actor is null then
    raise exception 'Authentication is required to update an order.'
      using errcode = '42501';
  end if;
  if pg_catalog.length(v_note) > 500 then
    raise exception 'The note must be at most 500 characters.' using errcode = '22023';
  end if;
  if v_note = '' then v_note := null; end if;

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
  if v_order.status not in ('pending', 'accepted', 'processing') then
    raise exception 'A cancellation can only be requested while the order is pending, accepted, or processing. This order is %.',
      v_order.status using errcode = 'P0001';
  end if;

  update public.orders as o
  set status = 'cancellation_requested',
      cancellation_return_status = v_order.status,
      cancellation_requested_at = pg_catalog.now()
  where o.id = v_order.id
  returning o.* into v_order;

  perform public.record_order_status_history(
    v_order.id, v_order.shop_id, v_order.cancellation_return_status, 'cancellation_requested', v_actor, v_note
  );

  return v_order;
end;
$$;

-- Reject a recorded cancellation request: the order returns to the status
-- it held before the request. No stock is restored.
create or replace function public.reject_order_cancellation(
  p_order_id uuid,
  p_note text default null
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_note text := pg_catalog.btrim(coalesce(p_note, ''));
  v_order public.orders;
  v_target text;
begin
  if v_actor is null then
    raise exception 'Authentication is required to update an order.'
      using errcode = '42501';
  end if;
  if pg_catalog.length(v_note) > 500 then
    raise exception 'The note must be at most 500 characters.' using errcode = '22023';
  end if;
  if v_note = '' then v_note := null; end if;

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
  if v_order.status <> 'cancellation_requested' then
    raise exception 'This order has no pending cancellation request. Its status is %.',
      v_order.status using errcode = 'P0001';
  end if;

  v_target := v_order.cancellation_return_status;

  update public.orders as o
  set status = v_target,
      cancellation_return_status = null,
      cancellation_requested_at = null
  where o.id = v_order.id
  returning o.* into v_order;

  perform public.record_order_status_history(
    v_order.id, v_order.shop_id, 'cancellation_requested', v_target, v_actor, v_note
  );

  return v_order;
end;
$$;

-- Approve a recorded cancellation request: cancel the order and restore
-- any stock that was deducted at acceptance, in the same transaction.
-- Orders cancelled from pending restore nothing. Restoration is
-- exactly-once (see restore_order_stock).
create or replace function public.approve_order_cancellation(
  p_order_id uuid,
  p_note text default null
)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_note text := pg_catalog.btrim(coalesce(p_note, ''));
  v_order public.orders;
begin
  if v_actor is null then
    raise exception 'Authentication is required to update an order.'
      using errcode = '42501';
  end if;
  if pg_catalog.length(v_note) > 500 then
    raise exception 'The note must be at most 500 characters.' using errcode = '22023';
  end if;
  if v_note = '' then v_note := null; end if;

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
  if v_order.status <> 'cancellation_requested' then
    raise exception 'This order has no pending cancellation request. Its status is %.',
      v_order.status using errcode = 'P0001';
  end if;

  perform public.restore_order_stock(v_order.id);

  update public.orders as o
  set status = 'cancelled',
      cancelled_at = pg_catalog.now(),
      cancellation_return_status = null,
      cancellation_requested_at = null
  where o.id = v_order.id
  returning o.* into v_order;

  perform public.record_order_status_history(
    v_order.id, v_order.shop_id, 'cancellation_requested', 'cancelled', v_actor, v_note
  );

  return v_order;
end;
$$;

-- Seller-initiated cancellation of an accepted order (PRD: "Sellers may
-- cancel accepted orders with a reason"). Restores deducted tracked stock
-- exactly once, in the same transaction. Pending orders use reject_order.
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
  if v_order.status = 'pending' then
    raise exception 'A pending order should be rejected rather than cancelled.'
      using errcode = 'P0001';
  end if;
  if v_order.status not in ('accepted', 'processing', 'ready_for_collection', 'out_for_delivery', 'cancellation_requested') then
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

-- Seller order list for one shop: server-side search (reference, customer
-- name, WhatsApp digits), status/fulfilment/date filters, and pagination.
-- total_count is the filtered row count for paging.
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
  v_digits text := pg_catalog.regexp_replace(
    coalesce(p_search, ''), '\D', '', 'g'
  );
  v_limit integer := pg_catalog.least(pg_catalog.greatest(coalesce(p_limit, 20), 1), 100);
  v_offset integer := pg_catalog.greatest(coalesce(p_offset, 0), 0);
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
      or (v_digits <> '' and position(
           v_digits in pg_catalog.replace(o.customer_whatsapp, '+', '')
         ) > 0)
    )
  order by o.submitted_at desc, o.id desc
  limit v_limit
  offset v_offset;
end;
$$;

-- Per-status order counts for one shop (dashboard indicators/badges).
create or replace function public.get_seller_order_counts(p_shop_id uuid)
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
  if not public.is_shop_member(p_shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;

  return query
  select o.status, pg_catalog.count(*)
  from public.orders as o
  where o.shop_id = p_shop_id
  group by o.status
  order by o.status;
end;
$$;

-- Full seller order detail: immutable item snapshots plus status history.
create or replace function public.get_seller_order_detail(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders;
  v_shop_name text;
  v_shop_slug text;
  v_items jsonb;
  v_history jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication is required to view an order.'
      using errcode = '42501';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = p_order_id;

  if not found then
    raise exception 'Order was not found.' using errcode = 'P0002';
  end if;
  if not public.is_shop_member(v_order.shop_id) then
    raise exception 'You do not have permission to manage orders for this shop.'
      using errcode = '42501';
  end if;

  select s.name, s.slug into v_shop_name, v_shop_slug
  from public.shops as s
  where s.id = v_order.shop_id;

  select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at', entry ->> 'id')
  into v_items
  from (
    select pg_catalog.jsonb_build_object(
      'order_item_id', oi.id,
      'product_id', oi.product_id,
      'variant_id', oi.variant_id,
      'product_title', oi.product_title,
      'variant_name', oi.variant_name,
      'variant_attributes', oi.variant_attributes,
      'quantity', oi.quantity,
      'unit_price_minor', oi.unit_price_minor,
      'currency', oi.currency,
      'line_total_minor', oi.line_total_minor,
      'created_at', oi.created_at
    ) as entry
    from public.order_items as oi
    where oi.order_id = v_order.id
    order by oi.created_at, oi.id
  ) as ordered_items;

  select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at', entry ->> 'id')
  into v_history
  from (
    select pg_catalog.jsonb_build_object(
      'previous_status', h.previous_status,
      'new_status', h.new_status,
      'actor_kind', h.actor_kind,
      'note', h.note,
      'created_at', h.created_at,
      'id', h.id
    ) as entry
    from public.order_status_history as h
    where h.order_id = v_order.id
    order by h.created_at, h.id
  ) as ordered_history;

  return pg_catalog.jsonb_build_object(
    'order_id', v_order.id,
    'order_reference', v_order.order_reference,
    'shop_id', v_order.shop_id,
    'shop_name', v_shop_name,
    'shop_slug', v_shop_slug,
    'customer_name', v_order.customer_name,
    'customer_whatsapp', v_order.customer_whatsapp,
    'fulfillment_method', v_order.fulfillment_method,
    'delivery_details', v_order.delivery_details,
    'subtotal_minor', v_order.subtotal_minor,
    'delivery_fee_minor', v_order.delivery_fee_minor,
    'total_minor', v_order.total_minor,
    'status', v_order.status,
    'submitted_at', v_order.submitted_at,
    'accepted_at', v_order.accepted_at,
    'rejected_at', v_order.rejected_at,
    'processing_at', v_order.processing_at,
    'ready_for_collection_at', v_order.ready_for_collection_at,
    'out_for_delivery_at', v_order.out_for_delivery_at,
    'completed_at', v_order.completed_at,
    'cancelled_at', v_order.cancelled_at,
    'cancellation_requested_at', v_order.cancellation_requested_at,
    'cancellation_return_status', v_order.cancellation_return_status,
    'updated_at', v_order.updated_at,
    'items', coalesce(v_items, '[]'::jsonb),
    'history', coalesce(v_history, '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.accept_order(uuid) from public;
revoke execute on function public.accept_order(uuid) from anon;
grant execute on function public.accept_order(uuid) to authenticated;

revoke execute on function public.reject_order(uuid, text) from public;
revoke execute on function public.reject_order(uuid, text) from anon;
grant execute on function public.reject_order(uuid, text) to authenticated;

revoke execute on function public.transition_order_status(uuid, text, text) from public;
revoke execute on function public.transition_order_status(uuid, text, text) from anon;
grant execute on function public.transition_order_status(uuid, text, text) to authenticated;

revoke execute on function public.request_order_cancellation(uuid, text) from public;
revoke execute on function public.request_order_cancellation(uuid, text) from anon;
grant execute on function public.request_order_cancellation(uuid, text) to authenticated;

revoke execute on function public.reject_order_cancellation(uuid, text) from public;
revoke execute on function public.reject_order_cancellation(uuid, text) from anon;
grant execute on function public.reject_order_cancellation(uuid, text) to authenticated;

revoke execute on function public.approve_order_cancellation(uuid, text) from public;
revoke execute on function public.approve_order_cancellation(uuid, text) from anon;
grant execute on function public.approve_order_cancellation(uuid, text) to authenticated;

revoke execute on function public.cancel_order(uuid, text) from public;
revoke execute on function public.cancel_order(uuid, text) from anon;
grant execute on function public.cancel_order(uuid, text) to authenticated;

revoke execute on function public.list_seller_orders(uuid, text, text, text, timestamptz, timestamptz, integer, integer) from public;
revoke execute on function public.list_seller_orders(uuid, text, text, text, timestamptz, timestamptz, integer, integer) from anon;
grant execute on function public.list_seller_orders(uuid, text, text, text, timestamptz, timestamptz, integer, integer) to authenticated;

revoke execute on function public.get_seller_order_counts(uuid) from public;
revoke execute on function public.get_seller_order_counts(uuid) from anon;
grant execute on function public.get_seller_order_counts(uuid) to authenticated;

revoke execute on function public.get_seller_order_detail(uuid) from public;
revoke execute on function public.get_seller_order_detail(uuid) from anon;
grant execute on function public.get_seller_order_detail(uuid) to authenticated;
