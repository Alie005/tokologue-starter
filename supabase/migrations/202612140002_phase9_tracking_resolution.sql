-- Phase 9 follow-up: token resolution returns null instead of raising.
--
-- Writing the failed-attempt counter and then raising in the same
-- transaction would roll the counter back, so the counters could never
-- persist across failed RPCs. resolve_tracking_token therefore returns
-- a null order for malformed/unknown/revoked/rate-limited tokens;
-- get_tracking_order returns null jsonb (the frontend shows the same
-- generic invalid-link state) and the action RPCs translate null into
-- the generic invalid-link error. Function bodies below are the Phase 9
-- bodies with only this resolution change.

revoke execute on function public.record_customer_order_history(uuid, uuid, text, text, text) from authenticated;

-- Internal: resolve a raw tracking token to its order, or return null
-- when the token is malformed, unknown, revoked, or rate-limited.
-- Returning null (instead of raising) lets callers decide: the read RPC
-- returns an empty result (which also lets the attempt counter below
-- commit -- a counter written in a transaction that then raises would be
-- rolled back and never persist), while action RPCs translate null into
-- the same generic error. Failed lookups are counted per token hash;
-- hashes are refused after 30 failures within 15 minutes.
create or replace function public.resolve_tracking_token(p_token text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := pg_catalog.btrim(coalesce(p_token, ''));
  v_hash text;
  v_attempts integer;
  v_order public.orders;
begin
  v_hash := public.hash_tracking_token(v_token);

  if v_token ~ '^[0-9a-f]{64}$' then
    select o.* into v_order
    from public.order_tracking_tokens as t
    join public.orders as o on o.id = t.order_id
    where t.token_hash = v_hash
      and t.revoked_at is null;

    if found then
      return v_order;
    end if;
  end if;

  v_attempts := public.tracking_record_attempt('fail:' || v_hash, interval '15 minutes');
  if v_attempts > 30 then
    return null;
  end if;

  return null;
end;
$$;

revoke execute on function public.resolve_tracking_token(text) from public;
revoke execute on function public.resolve_tracking_token(text) from anon;
revoke execute on function public.resolve_tracking_token(text) from authenticated;
-- ---------------------------------------------------------------------------
-- create_order: 202612130001 body with tracking-token issuance added.
-- The return type gains tracking_token, so the function is dropped and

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

  select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at', entry ->> 'id')
  into v_items
  from (
    select pg_catalog.jsonb_build_object(
      'product_title', oi.product_title,
      'variant_name', oi.variant_name,
      'quantity', oi.quantity,
      'unit_price_minor', oi.unit_price_minor,
      'currency', oi.currency,
      'line_total_minor', oi.line_total_minor,
      'created_at', oi.created_at,
      'id', oi.id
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

  select pg_catalog.jsonb_agg(entry order by entry ->> 'created_at', entry ->> 'id')
  into v_reports
  from (
    select pg_catalog.jsonb_build_object(
      'category', r.category,
      'description', r.description,
      'status', r.status,
      'resolution_note', r.resolution_note,
      'created_at', r.created_at,
      'id', r.id
    ) as entry
    from public.order_issue_reports as r
    where r.order_id = v_order.id
    order by r.created_at, r.id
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

-- Customer confirms receipt. Eligible only from ready_for_collection /
-- out_for_delivery, which transition to completed. Repeating after

create or replace function public.confirm_tracking_receipt(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_previous text;
begin
  v_order := public.resolve_tracking_token(p_token);
  if v_order.id is null then
    raise exception 'This tracking link isn''t valid.' using errcode = 'P0002';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = v_order.id
  for update;

  if v_order.status = 'completed' then
    return pg_catalog.jsonb_build_object(
      'status', 'completed',
      'already_completed', true
    );
  end if;

  if v_order.status not in ('ready_for_collection', 'out_for_delivery') then
    raise exception 'Receipt can only be confirmed once your order is ready for collection or out for delivery.'
      using errcode = 'P0001';
  end if;

  v_previous := v_order.status;

  update public.orders as o
  set status = 'completed', completed_at = pg_catalog.now()
  where o.id = v_order.id;

  perform public.record_customer_order_history(
    v_order.id, v_order.shop_id, v_previous, 'completed',
    'Customer confirmed receipt'
  );

  return pg_catalog.jsonb_build_object(
    'status', 'completed',
    'already_completed', false
  );
end;
$$;

revoke execute on function public.confirm_tracking_receipt(text) from public;
grant execute on function public.confirm_tracking_receipt(text) to anon;
grant execute on function public.confirm_tracking_receipt(text) to authenticated;

-- Customer requests cancellation (Phase 8 model). Never restores stock;

create or replace function public.request_tracking_cancellation(
  p_token text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_previous text;
begin
  if pg_catalog.length(v_reason) > 500 then
    raise exception 'The cancellation reason must be at most 500 characters.'
      using errcode = '22023';
  end if;
  if v_reason = '' then v_reason := null; end if;

  v_order := public.resolve_tracking_token(p_token);
  if v_order.id is null then
    raise exception 'This tracking link isn''t valid.' using errcode = 'P0002';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = v_order.id
  for update;

  if v_order.status = 'cancellation_requested' then
    return pg_catalog.jsonb_build_object(
      'status', 'cancellation_requested',
      'already_requested', true
    );
  end if;

  if v_order.status not in ('pending', 'accepted', 'processing') then
    raise exception 'This order can no longer be cancelled. Its status is %.',
      v_order.status using errcode = 'P0001';
  end if;

  v_previous := v_order.status;

  update public.orders as o
  set status = 'cancellation_requested',
      cancellation_return_status = v_previous,
      cancellation_requested_at = pg_catalog.now()
  where o.id = v_order.id;

  perform public.record_customer_order_history(
    v_order.id, v_order.shop_id, v_previous, 'cancellation_requested', v_reason
  );

  return pg_catalog.jsonb_build_object(
    'status', 'cancellation_requested',
    'already_requested', false
  );
end;
$$;

revoke execute on function public.request_tracking_cancellation(text, text) from public;
grant execute on function public.request_tracking_cancellation(text, text) to anon;
grant execute on function public.request_tracking_cancellation(text, text) to authenticated;

-- Customer submits an issue report. Idempotent per (order, submission_key);
-- capped at 5 new reports per order per hour. Never changes order status

create or replace function public.submit_tracking_issue(
  p_token text,
  p_category text,
  p_description text,
  p_submission_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders;
  v_description text := pg_catalog.btrim(coalesce(p_description, ''));
  v_key text := pg_catalog.btrim(coalesce(p_submission_key, ''));
  v_inserted integer;
  v_recent integer;
begin
  if p_category is null or p_category not in (
    'not_received', 'incorrect_items', 'missing_items', 'damaged', 'other'
  ) then
    raise exception 'Choose a valid issue category.' using errcode = '22023';
  end if;
  if pg_catalog.length(v_description) < 1 or pg_catalog.length(v_description) > 1000 then
    raise exception 'Describe the issue in at most 1000 characters.' using errcode = '22023';
  end if;
  if pg_catalog.length(v_key) < 8 or pg_catalog.length(v_key) > 100 then
    raise exception 'Invalid submission reference.' using errcode = '22023';
  end if;

  v_order := public.resolve_tracking_token(p_token);
  if v_order.id is null then
    raise exception 'This tracking link isn''t valid.' using errcode = 'P0002';
  end if;

  select o.* into v_order
  from public.orders as o
  where o.id = v_order.id
  for update;

  -- Duplicate submission (same key): acknowledge without inserting again.
  if exists (
    select 1 from public.order_issue_reports as r
    where r.order_id = v_order.id and r.submission_key = v_key
  ) then
    return pg_catalog.jsonb_build_object('received', true, 'duplicate', true);
  end if;

  select pg_catalog.count(*)::integer into v_recent
  from public.order_issue_reports as r
  where r.order_id = v_order.id
    and r.created_at > pg_catalog.now() - interval '1 hour';
  if v_recent >= 5 then
    raise exception 'Too many issue reports were submitted recently for this order. Please contact the seller on WhatsApp.'
      using errcode = 'P0001';
  end if;

  insert into public.order_issue_reports (
    order_id, shop_id, category, description, submission_key
  ) values (
    v_order.id, v_order.shop_id, p_category, v_description, v_key
  )
  on conflict (order_id, submission_key) do nothing;

  get diagnostics v_inserted = row_count;

  return pg_catalog.jsonb_build_object(
    'received', true,
    'duplicate', v_inserted = 0
  );
end;
$$;

revoke execute on function public.submit_tracking_issue(text, text, text, text) from public;
grant execute on function public.submit_tracking_issue(text, text, text, text) to anon;
grant execute on function public.submit_tracking_issue(text, text, text, text) to authenticated;
