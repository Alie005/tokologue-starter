-- Phase 8/9 remediation fix: restore the 202612140002 null guard in
-- get_tracking_order (malformed/unknown/revoked tokens must resolve to
-- null jsonb so the attempt counter commits and the frontend shows the
-- generic invalid-link state). Body otherwise identical to 202612140004.

create or replace function public.get_tracking_order(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_shop_name text;
  v_shop_slug text;
  v_items jsonb;
  v_history jsonb;
  v_reports jsonb;
begin
  v_order := public.resolve_tracking_token(p_token);
  if v_order.id is null then
    return null;
  end if;

  select s.name, s.slug into v_shop_name, v_shop_slug
  from public.shops as s
  where s.id = v_order.shop_id;

  select pg_catalog.jsonb_agg(entry order by c_sort, id_sort)
  into v_items
  from (
    select pg_catalog.jsonb_build_object(
      'product_title', oi.product_title,
      'variant_name', oi.variant_name,
      'quantity', oi.quantity,
      'unit_price_minor', oi.unit_price_minor,
      'currency', oi.currency,
      'line_total_minor', oi.line_total_minor,
      'created_at', oi.created_at
    ) as entry,
    oi.created_at as c_sort,
    oi.id as id_sort
    from public.order_items as oi
    where oi.order_id = v_order.id
  ) as ordered_items;

  select pg_catalog.jsonb_agg(entry order by c_sort, id_sort)
  into v_history
  from (
    select pg_catalog.jsonb_build_object(
      'previous_status', h.previous_status,
      'new_status', h.new_status,
      'actor_kind', h.actor_kind,
      'note', h.note,
      'created_at', h.created_at
    ) as entry,
    h.created_at as c_sort,
    h.id as id_sort
    from public.order_status_history as h
    where h.order_id = v_order.id
  ) as ordered_history;

  select pg_catalog.jsonb_agg(entry order by c_sort, id_sort)
  into v_reports
  from (
    select pg_catalog.jsonb_build_object(
      'category', r.category,
      'description', r.description,
      'status', r.status,
      'resolution_note', r.resolution_note,
      'created_at', r.created_at
    ) as entry,
    r.created_at as c_sort,
    r.id as id_sort
    from public.order_issue_reports as r
    where r.order_id = v_order.id
  ) as ordered_reports;

  return pg_catalog.jsonb_build_object(
    'order_reference', v_order.order_reference,
    'shop_name', v_shop_name,
    'shop_slug', v_shop_slug,
    'customer_name', v_order.customer_name,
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
    'can_confirm_receipt', v_order.status in ('ready_for_collection', 'out_for_delivery'),
    'can_request_cancellation', v_order.status in ('pending', 'accepted', 'processing'),
    'cancellation_pending', v_order.status = 'cancellation_requested',
    'items', coalesce(v_items, '[]'::jsonb),
    'history', coalesce(v_history, '[]'::jsonb),
    'issue_reports', coalesce(v_reports, '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.get_tracking_order(text) from public;
grant execute on function public.get_tracking_order(text) to anon;
grant execute on function public.get_tracking_order(text) to authenticated;
