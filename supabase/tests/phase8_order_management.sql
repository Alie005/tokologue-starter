-- Phase 8: Order management transaction, authorization, and lifecycle tests.
--
-- Run the whole script in one execution from the staging administrative
-- connection. Test data is rolled back at the end. This script contains no
-- schema changes and no COMMIT. Genuinely concurrent acceptance is covered
-- separately by phase8_concurrency.ps1 (parallel CLI sessions).
--
-- Requires migrations through 202612130002_phase8_order_history_opening_row.sql.

begin;

-- Test-only helper: create an order through the anonymous checkout path.
create or replace function pg_temp.make_order(
  p_key text,
  p_slug text,
  p_name text,
  p_phone text,
  p_method text,
  p_details jsonb,
  p_items jsonb,
  p_ack boolean default false
)
returns table (
  order_id uuid,
  order_reference text,
  total_minor bigint,
  status text
)
language plpgsql
as $$
begin
  set local role anon;
  return query
  select co.order_id, co.order_reference, co.total_minor, co.status
  from public.create_order(
    p_key, p_slug, p_name, p_phone, p_method, p_details, p_items, p_ack
  ) as co;
  reset role;
end;
$$;

do $phase8$
declare
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_user_c uuid := gen_random_uuid();
  v_account_a uuid;
  v_account_b uuid;
  v_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_category uuid := gen_random_uuid();
  v_shop_a uuid := gen_random_uuid();
  v_slug_a text;
  v_shop_b uuid := gen_random_uuid();
  v_slug_b text;
  v_p_tracked uuid := gen_random_uuid();
  v_p_untracked uuid := gen_random_uuid();
  v_p_variant uuid := gen_random_uuid();
  v_var1 uuid := gen_random_uuid();
  v_var2 uuid := gen_random_uuid();
  v_p_prodlevel uuid := gen_random_uuid();
  v_varpl uuid := gen_random_uuid();
  v_p_multi_a uuid := gen_random_uuid();
  v_p_multi_b uuid := gen_random_uuid();
  v_p_b uuid := gen_random_uuid();
  v_order_id uuid;
  v_order_ref text;
  v_status text;
  v_qty integer;
  v_count bigint;
  v_events bigint;
  v_dummy_total bigint;
  v_accept_order uuid;
  v_accept_ref text;
  v_tracked_flag boolean;
  v_insufficient_order uuid;
  v_rejected_order uuid;
  v_detail jsonb;
  v_total_count bigint;
  v_row_count bigint;
  v_pending_count bigint;
  v_rec record;
  v_multi_order uuid;
  v_delivery_order uuid;
  v_cancel_order uuid;
  v_pending_cancel uuid;
  v_direct_cancel uuid;
  v_b_order uuid;
  v_b_ref text;
  v_snap_order uuid;
  v_search_one uuid;
  v_search_one_ref text;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  v_slug_a := 'phase8-a-' || v_token;
  v_slug_b := 'phase8-b-' || v_token;

  insert into auth.users (id, email, aud, role)
  values
    (v_user_a, 'p8-a-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_b, 'p8-b-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_c, 'p8-c-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account_a from public.seller_accounts where owner_profile_id = v_user_a;
  select id into v_account_b from public.seller_accounts where owner_profile_id = v_user_b;
  if v_account_a is null or v_account_b is null then
    raise exception 'Phase 2 did not create isolated seller accounts.';
  end if;

  -- Member (non-owner) of account A: may manage shop A orders, nothing else.
  insert into public.seller_account_users (seller_account_id, profile_id, role)
  values (v_account_a, v_user_c, 'member');

  update public.seller_accounts
  set trial_started_at = pg_catalog.now()
  where id in (v_account_a, v_account_b);

  insert into public.platform_categories (id, name, slug, sort_order, is_active)
  values (v_category, 'Phase8 Category ' || v_token, 'phase8-category-' || v_token, 0, true);

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods) values
    (v_shop_a, v_account_a, 'Phase8 Shop A ' || v_token, v_slug_a, 'published', 'Shop A', '{"delivery": true, "collection": true}'::jsonb),
    (v_shop_b, v_account_b, 'Phase8 Shop B ' || v_token, v_slug_b, 'published', 'Shop B', '{"delivery": true, "collection": true}'::jsonb);

  insert into public.products (id, shop_id, title, description, price_minor, platform_category_id, status) values
    (v_p_tracked, v_shop_a, 'Phase8 Tracked ' || v_token, 'Tracked product', 2000, v_category, 'published'),
    (v_p_untracked, v_shop_a, 'Phase8 Untracked ' || v_token, 'Untracked product', 3000, v_category, 'published'),
    (v_p_variant, v_shop_a, 'Phase8 Variant ' || v_token, 'Variant product', 1000, null, 'published'),
    (v_p_prodlevel, v_shop_a, 'Phase8 ProdLevel ' || v_token, 'Product-level tracked', 2500, null, 'published'),
    (v_p_multi_a, v_shop_a, 'Phase8 Multi A ' || v_token, 'Multi A', 1000, null, 'published'),
    (v_p_multi_b, v_shop_a, 'Phase8 Multi B ' || v_token, 'Multi B', 1000, null, 'published'),
    (v_p_b, v_shop_b, 'Phase8 B Product ' || v_token, 'Shop B product', 500, null, 'published');

  insert into public.product_variants (id, product_id, name, sku, attributes, price_minor, currency, sort_order, is_active) values
    (v_var1, v_p_variant, 'Large', 'SKU-P8-V1-' || v_token, '{"Size":"Large"}'::jsonb, 1500, 'KES', 0, true),
    (v_var2, v_p_variant, 'Small', 'SKU-P8-V2-' || v_token, '{"Size":"Small"}'::jsonb, null, 'KES', 1, true),
    (v_varpl, v_p_prodlevel, 'Standard', 'SKU-P8-PL-' || v_token, '{"Size":"Standard"}'::jsonb, null, 'KES', 0, true);

  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers) values
    (gen_random_uuid(), v_shop_a, v_p_tracked, null, true, 10, true),
    (gen_random_uuid(), v_shop_a, v_p_untracked, null, false, null, false),
    (gen_random_uuid(), v_shop_a, v_p_variant, v_var1, true, 5, true),
    (gen_random_uuid(), v_shop_a, v_p_variant, v_var2, true, 0, true),
    (gen_random_uuid(), v_shop_a, v_p_prodlevel, null, true, 3, true),
    (gen_random_uuid(), v_shop_a, v_p_multi_a, null, true, 4, true),
    (gen_random_uuid(), v_shop_a, v_p_multi_b, null, true, 2, true),
    (gen_random_uuid(), v_shop_b, v_p_b, null, false, null, false);

  -- =========================================================================
  -- 1. Creation: stored reference format, opening history, no stock movement
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-create-' || v_token, v_slug_a, 'Jane Muthoni', '0712345678', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 2)), false
  );
  if v_status <> 'pending' then raise exception 'Expected pending, got %', v_status; end if;
  if v_order_ref !~ '^ORD-[0-9A-F]{16}$' then
    raise exception 'Expected stored ORD-16hex reference, got %', v_order_ref;
  end if;

  select count(*) into v_count from public.order_status_history
  where order_id = v_order_id and previous_status is null and new_status = 'pending' and actor_kind = 'system';
  if v_count <> 1 then raise exception 'Expected one opening history row, got %', v_count; end if;

  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  if v_qty <> 10 then raise exception 'Checkout must not deduct stock, got %', v_qty; end if;

  -- Keep this order for the acceptance scenario below.
  v_accept_order := v_order_id;
  v_accept_ref := v_order_ref;

  -- =========================================================================
  -- 2. Acceptance: tracked product deduction, history, double-accept guard
  -- =========================================================================
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  select status into v_status from public.accept_order(v_accept_order);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  if v_status <> 'accepted' then raise exception 'Expected accepted, got %', v_status; end if;

  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  if v_qty <> 8 then raise exception 'Expected tracked stock 8 after deduction, got %', v_qty; end if;

  select count(*) into v_events from public.inventory_events
  where product_id = v_p_tracked and event_kind = 'order_deduction'
    and operation_ref = 'accept:' || v_accept_order::text || ':' || (select id from public.inventory_items where product_id = v_p_tracked and variant_id is null)::text;
  if v_events <> 1 then raise exception 'Expected one deduction event, got %', v_events; end if;

  select count(*) into v_count from public.order_status_history
  where order_id = v_accept_order and previous_status = 'pending' and new_status = 'accepted'
    and actor_kind = 'seller' and actor_profile_id = v_user_a;
  if v_count <> 1 then raise exception 'Expected one accepted history row by seller A, got %', v_count; end if;

  -- Repeated acceptance must fail without touching stock/events/history.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  begin
    perform public.accept_order(v_accept_order);
    raise exception 'Expected double-accept rejection';
  exception when others then
    if sqlerrm not like 'Only a pending order can be accepted%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  if v_qty <> 8 then raise exception 'Double accept must not deduct again, got %', v_qty; end if;
  select count(*) into v_count from public.order_status_history where order_id = v_accept_order and new_status = 'accepted';
  if v_count <> 1 then raise exception 'Double accept must not add history, got %', v_count; end if;

  -- =========================================================================
  -- 3. Acceptance: variant-level deduction by a non-owner shop member
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-variant-' || v_token, v_slug_a, 'Peter Otieno', '0798765432', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_variant, 'variant_id', v_var1, 'quantity', 2)), false
  );
  if v_dummy_total <> 3000 then raise exception 'Expected variant total 3000, got %', v_dummy_total; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_c::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_c::text, true);
  set local role authenticated;
  select status into v_status from public.accept_order(v_order_id);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  if v_status <> 'accepted' then raise exception 'Member accept failed, got %', v_status; end if;
  select quantity_on_hand into v_qty from public.inventory_items where variant_id = v_var1;
  if v_qty <> 3 then raise exception 'Expected variant stock 3, got %', v_qty; end if;
  select count(*) into v_count from public.order_status_history
  where order_id = v_order_id and new_status = 'accepted' and actor_profile_id = v_user_c;
  if v_count <> 1 then raise exception 'Expected accepted history by member C, got %', v_count; end if;

  -- =========================================================================
  -- 4. Acceptance: product-level fallback for a variant without its own row
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-prodlevel-' || v_token, v_slug_a, 'Amina Yusuf', '0711222333', 'delivery',
    jsonb_build_object('area', 'Mombasa', 'notes', 'Leave at gate'),
    jsonb_build_array(jsonb_build_object('product_id', v_p_prodlevel, 'variant_id', v_varpl, 'quantity', 1)), false
  );

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  select status into v_status from public.accept_order(v_order_id);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  if v_status <> 'accepted' then raise exception 'Expected accepted, got %', v_status; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_prodlevel and variant_id is null;
  if v_qty <> 2 then raise exception 'Expected product-level stock 2 after fallback deduction, got %', v_qty; end if;

  -- =========================================================================
  -- 5. Acceptance: untracked items stay untracked and record no events
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-untracked-' || v_token, v_slug_a, 'David Kiprop', '0700111222', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_untracked, 'quantity', 5)), false
  );

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  select status into v_status from public.accept_order(v_order_id);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  if v_status <> 'accepted' then raise exception 'Expected accepted, got %', v_status; end if;
  select is_tracked, quantity_on_hand into v_tracked_flag, v_qty
  from public.inventory_items where product_id = v_p_untracked and variant_id is null;
  if v_tracked_flag then raise exception 'Untracked item must remain untracked'; end if;
  if v_qty is not null then raise exception 'Untracked quantity must stay null, got %', v_qty; end if;
  select count(*) into v_events from public.inventory_events where product_id = v_p_untracked;
  if v_events <> 0 then raise exception 'Untracked acceptance must record no events, got %', v_events; end if;

  -- =========================================================================
  -- 6. Acceptance: insufficient tracked stock at accept time rejects wholly
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-insufficient-' || v_token, v_slug_a, 'Grace Wanjiru', '0733444555', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 2)), false
  );
  v_insufficient_order := v_order_id;

  -- Drain stock below the ordered quantity (simulates intervening sales).
  update public.inventory_items set quantity_on_hand = 1
  where product_id = v_p_tracked and variant_id is null;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  begin
    perform public.accept_order(v_insufficient_order);
    raise exception 'Expected insufficient-stock acceptance rejection';
  exception when others then
    if sqlerrm not like 'Insufficient stock for%requested 2, available 1%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  select status into v_status from public.orders where id = v_insufficient_order;
  if v_status <> 'pending' then raise exception 'Rejected acceptance must leave order pending, got %', v_status; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  if v_qty <> 1 then raise exception 'Failed acceptance must not deduct, got %', v_qty; end if;
  select count(*) into v_count from public.order_status_history
  where order_id = v_insufficient_order and new_status = 'accepted';
  if v_count <> 0 then raise exception 'Failed acceptance must not write history, got %', v_count; end if;

  -- Restore drained stock for later scenarios.
  update public.inventory_items set quantity_on_hand = 8
  where product_id = v_p_tracked and variant_id is null;

  -- =========================================================================
  -- 7. Acceptance: multi-item order rolls back entirely when one item fails
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-multi-' || v_token, v_slug_a, 'Brian Mutiso', '0744555666', 'collection', null,
    jsonb_build_array(
      jsonb_build_object('product_id', v_p_multi_a, 'quantity', 2),
      jsonb_build_object('product_id', v_p_multi_b, 'quantity', 2)
    ), false
  );
  v_multi_order := v_order_id;

  update public.inventory_items set quantity_on_hand = 0
  where product_id = v_p_multi_b and variant_id is null;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  begin
    perform public.accept_order(v_multi_order);
    raise exception 'Expected multi-item acceptance rejection';
  exception when others then
    if sqlerrm not like 'Insufficient stock for%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_multi_a and variant_id is null;
  if v_qty <> 4 then raise exception 'Multi-item rollback must not deduct the available item, got %', v_qty; end if;
  select count(*) into v_events from public.inventory_events
  where product_id in (v_p_multi_a, v_p_multi_b) and event_kind = 'order_deduction';
  if v_events <> 0 then raise exception 'Failed multi-item acceptance must write no events, got %', v_events; end if;
  select status into v_status from public.orders where id = v_multi_order;
  if v_status <> 'pending' then raise exception 'Failed multi-item acceptance must leave order pending, got %', v_status; end if;

  update public.inventory_items set quantity_on_hand = 2
  where product_id = v_p_multi_b and variant_id is null;

  -- =========================================================================
  -- 8. Rejection: reason required, recorded, no stock movement, terminal
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-reject-' || v_token, v_slug_a, 'Faith Nyambura', '0755666777', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false
  );
  v_rejected_order := v_order_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  begin
    perform public.reject_order(v_rejected_order, '  ');
    raise exception 'Expected empty-reason rejection guard';
  exception when others then
    if sqlerrm not like 'A rejection reason is required%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  select status into v_status from public.orders where id = v_rejected_order;
  if v_status <> 'pending' then raise exception 'Empty reason must not change status, got %', v_status; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  select status into v_status from public.reject_order(v_rejected_order, 'Seller is out of stock');
  begin
    perform public.reject_order(v_rejected_order, 'Again');
    raise exception 'Expected second-rejection guard';
  exception when others then
    if sqlerrm not like 'Only a pending order can be rejected%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  if v_status <> 'rejected' then raise exception 'Expected rejected, got %', v_status; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  if v_qty <> 8 then raise exception 'Rejection must not move stock, got %', v_qty; end if;
  select count(*) into v_count from public.order_status_history
  where order_id = v_rejected_order and new_status = 'rejected' and note = 'Seller is out of stock';
  if v_count <> 1 then raise exception 'Expected rejection history with reason, got %', v_count; end if;

  -- =========================================================================
  -- 9. Fulfilment transitions and invalid-transition guards
  -- =========================================================================
  -- v_accept_order is a collection order in status accepted.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  select status into v_status from public.transition_order_status(v_accept_order, 'processing', null);
  begin
    perform public.transition_order_status(v_accept_order, 'out_for_delivery', null);
    raise exception 'Expected collection out-for-delivery guard';
  exception when others then
    if sqlerrm not like 'A collection order cannot be marked out for delivery%' then raise; end if;
  end;
  select status into v_status from public.transition_order_status(v_accept_order, 'ready_for_collection', null);
  select status into v_status from public.transition_order_status(v_accept_order, 'completed', null);
  begin
    perform public.transition_order_status(v_accept_order, 'processing', null);
    raise exception 'Expected terminal-state guard';
  exception when others then
    if sqlerrm not like 'Cannot move an order from completed to processing%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_status <> 'completed' then raise exception 'Expected completed, got %', v_status; end if;

  -- Delivery mirror: ready_for_collection must be refused.
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-delivery-flow-' || v_token, v_slug_a, 'George Maina', '0766777888', 'delivery',
    jsonb_build_object('area', 'Thika', 'notes', 'Gate B'),
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false
  );
  v_delivery_order := v_order_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  perform public.accept_order(v_delivery_order);
  perform public.transition_order_status(v_delivery_order, 'processing', null);
  begin
    perform public.transition_order_status(v_delivery_order, 'ready_for_collection', null);
    raise exception 'Expected delivery ready-for-collection guard';
  exception when others then
    if sqlerrm not like 'A delivery order cannot be marked ready for collection%' then raise; end if;
  end;
  select status into v_status from public.transition_order_status(v_delivery_order, 'out_for_delivery', null);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_status <> 'out_for_delivery' then raise exception 'Expected out_for_delivery, got %', v_status; end if;

  -- Pending orders cannot jump straight into fulfilment states.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  begin
    perform public.transition_order_status(v_insufficient_order, 'processing', null);
    raise exception 'Expected pending-transition guard';
  exception when others then
    if sqlerrm not like 'Cannot move an order from pending to processing%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- =========================================================================
  -- 10. Cancellation request lifecycle with tracked-stock restoration
  --     (tracked stock is 7 after the delivery-flow acceptance above)
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-cancel-' || v_token, v_slug_a, 'Mercy Achieng', '0777888999', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false
  );
  v_cancel_order := v_order_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  perform public.accept_order(v_cancel_order);
  perform public.transition_order_status(v_cancel_order, 'processing', null);
  select status into v_status from public.request_order_cancellation(v_cancel_order, 'Customer asked via WhatsApp');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_status <> 'cancellation_requested' then raise exception 'Expected cancellation_requested, got %', v_status; end if;

  select cancellation_return_status into v_status from public.orders where id = v_cancel_order;
  if v_status <> 'processing' then raise exception 'Expected return status processing, got %', v_status; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  if v_qty <> 6 then raise exception 'Expected stock 6 after accept, got %', v_qty; end if;

  -- While a cancellation is requested the order cannot be accepted/progressed.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  begin
    perform public.accept_order(v_cancel_order);
    raise exception 'Expected accept guard during cancellation request';
  exception when others then
    if sqlerrm not like 'Only a pending order can be accepted%' then raise; end if;
  end;
  begin
    perform public.transition_order_status(v_cancel_order, 'ready_for_collection', null);
    raise exception 'Expected transition guard during cancellation request';
  exception when others then
    if sqlerrm not like 'Cannot move an order from cancellation_requested to ready_for_collection%' then raise; end if;
  end;
  -- Rejecting the request returns the order to processing, stock untouched.
  select status into v_status from public.reject_order_cancellation(v_cancel_order, 'Customer confirmed still wants it');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_status <> 'processing' then raise exception 'Expected processing after cancellation rejection, got %', v_status; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  if v_qty <> 6 then raise exception 'Rejected cancellation must not restore stock, got %', v_qty; end if;
  select count(*) into v_events from public.inventory_events
  where event_kind = 'stock_restoration' and operation_ref like 'cancel:' || v_cancel_order::text || ':%';
  if v_events <> 0 then raise exception 'Rejected cancellation must write no restoration events, got %', v_events; end if;

  -- Request again and approve: cancelled with exactly-once restoration.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  perform public.request_order_cancellation(v_cancel_order, null);
  select status into v_status from public.approve_order_cancellation(v_cancel_order, 'Approved in WhatsApp chat');
  begin
    perform public.approve_order_cancellation(v_cancel_order, null);
    raise exception 'Expected second-approval guard';
  exception when others then
    if sqlerrm not like '%no pending cancellation request%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_status <> 'cancelled' then raise exception 'Expected cancelled, got %', v_status; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  if v_qty <> 7 then raise exception 'Expected stock restored to 7, got %', v_qty; end if;
  select count(*) into v_events from public.inventory_events
  where event_kind = 'stock_restoration' and operation_ref like 'cancel:' || v_cancel_order::text || ':%'
    and quantity_delta = 1;
  if v_events <> 1 then raise exception 'Expected exactly one restoration event of +1, got %', v_events; end if;
  select count(*) into v_count from public.order_status_history
  where order_id = v_cancel_order and new_status = 'cancelled';
  if v_count <> 1 then raise exception 'Expected one cancelled history row, got %', v_count; end if;

  -- =========================================================================
  -- 11. Cancellation approved from pending restores nothing
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-cancel-pending-' || v_token, v_slug_a, 'Kevin Omondi', '0788999000', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false
  );
  v_pending_cancel := v_order_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  perform public.request_order_cancellation(v_pending_cancel, 'Changed mind');
  select status into v_status from public.approve_order_cancellation(v_pending_cancel, null);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_status <> 'cancelled' then raise exception 'Expected cancelled, got %', v_status; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  if v_qty <> 7 then raise exception 'Pending cancellation must not change stock, got %', v_qty; end if;
  select count(*) into v_events from public.inventory_events
  where event_kind = 'stock_restoration' and operation_ref like 'cancel:' || v_pending_cancel::text || ':%';
  if v_events <> 0 then raise exception 'Pending cancellation must write no restoration events, got %', v_events; end if;

  -- Cancellation cannot be requested on terminal orders.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  begin
    perform public.request_order_cancellation(v_cancel_order, null);
    raise exception 'Expected terminal cancellation-request guard';
  exception when others then
    if sqlerrm not like 'A cancellation can only be requested%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- =========================================================================
  -- 12. Direct seller cancellation restores exactly the deducted quantity
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-direct-cancel-' || v_token, v_slug_a, 'Lucy Wambui', '0799000111', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 2)), false
  );
  v_direct_cancel := v_order_id;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  perform public.accept_order(v_direct_cancel);
  select status into v_status from public.cancel_order(v_direct_cancel, 'Customer unreachable');
  begin
    perform public.cancel_order(v_direct_cancel, 'Again');
    raise exception 'Expected second-cancel guard';
  exception when others then
    if sqlerrm not like 'This order can no longer be cancelled%' then raise; end if;
  end;
  -- Phase 8/9 corrections (Workstream D): a pending order may now be
  -- cancelled directly on behalf of the customer. No stock was deducted
  -- for the insufficient-stock order, so nothing is restored by this.
  select status into v_status from public.cancel_order(v_insufficient_order, 'Customer asked to cancel');
  if v_status <> 'cancelled' then
    raise exception 'Expected pending order to cancel directly, got %', v_status;
  end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_status <> 'cancelled' then raise exception 'Expected cancelled, got %', v_status; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_tracked and variant_id is null;
  if v_qty <> 7 then raise exception 'Expected stock back to 7 after direct cancel, got %', v_qty; end if;
  select count(*) into v_events from public.inventory_events
  where event_kind = 'stock_restoration' and operation_ref like 'cancel:' || v_direct_cancel::text || ':%'
    and quantity_delta = 2;
  if v_events <> 1 then raise exception 'Expected one restoration event of +2, got %', v_events; end if;

  -- =========================================================================
  -- 13. Authorization and privacy
  -- =========================================================================
  -- Shop B order used for cross-shop assertions below and in section 15.
  select * into v_b_order, v_b_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-shop-b-' || v_token, v_slug_b, 'B Buyer ' || v_token, '0700777888', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_b, 'quantity', 1)), false
  );

  -- Seller B cannot accept, view, list, or count shop A orders.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  set local role authenticated;
  begin
    perform public.accept_order(v_insufficient_order);
    raise exception 'Expected cross-seller accept rejection';
  exception when others then
    if sqlerrm not like '%permission to manage orders%' then raise; end if;
  end;
  begin
    perform public.get_seller_order_detail(v_insufficient_order);
    raise exception 'Expected cross-seller detail rejection';
  exception when others then
    if sqlerrm not like '%permission to manage orders%' then raise; end if;
  end;
  begin
    perform public.list_seller_orders(v_shop_a);
    raise exception 'Expected cross-seller list rejection';
  exception when others then
    if sqlerrm not like '%permission to manage orders%' then raise; end if;
  end;
  begin
    perform public.get_seller_order_counts(v_shop_a);
    raise exception 'Expected cross-seller counts rejection';
  exception when others then
    if sqlerrm not like '%permission to manage orders%' then raise; end if;
  end;
  -- Seller B cannot assign statuses directly either.
  begin
    update public.orders set status = 'accepted' where id = v_insufficient_order;
    raise exception 'Expected direct-update denial';
  exception when others then
    if sqlerrm not like '%permission denied%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- Member C of account A cannot touch shop B orders.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_c::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_c::text, true);
  set local role authenticated;
  begin
    perform public.get_seller_order_detail(v_b_order);
    raise exception 'Expected cross-shop member detail rejection';
  exception when others then
    if sqlerrm not like '%permission to manage orders%' then raise; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- Anonymous callers: no order RPCs, no direct table reads.
  set local role anon;
  begin
    perform public.accept_order(v_insufficient_order);
    raise exception 'Expected anonymous accept rejection';
  exception when others then
    if sqlerrm not like 'Authentication is required%' and sqlerrm not like '%permission denied%' then raise; end if;
  end;
  begin
    select count(*) into v_count from public.orders;
    raise exception 'Expected anonymous select denial';
  exception when others then
    if sqlerrm not like '%permission denied%' then raise; end if;
  end;
  reset role;

  select status into v_status from public.orders where id = v_insufficient_order;
  -- 'cancelled' by the owning seller in section 12 (Workstream D); none of
  -- the unauthorized attempts above may have changed it further.
  if v_status <> 'cancelled' then raise exception 'Unauthorized attempts must not change the order, got %', v_status; end if;

  -- =========================================================================
  -- 14. History is append-only; snapshots survive catalogue edits
  -- =========================================================================
  begin
    update public.order_status_history set note = 'tamper' where order_id = v_accept_order;
    raise exception 'Expected append-only guard';
  exception when others then
    if sqlerrm not like '%append-only%' then raise; end if;
  end;

  select * into v_snap_order, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-snapshot-' || v_token, v_slug_a, 'Snapshot Buyer', '0711000222', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_prodlevel, 'variant_id', v_varpl, 'quantity', 1)), false
  );

  update public.products
  set title = 'Renamed Title ' || v_token, price_minor = 9999, status = 'draft'
  where id = v_p_prodlevel;
  update public.product_variants
  set name = 'Renamed Variant', price_minor = 8888
  where id = v_varpl;

  select pg_catalog.jsonb_build_object(
    'title', oi.product_title, 'variant', oi.variant_name, 'price', oi.unit_price_minor
  ) into v_detail
  from public.order_items as oi
  where oi.order_id = v_snap_order;

  if v_detail ->> 'title' <> 'Phase8 ProdLevel ' || v_token then
    raise exception 'Snapshot title changed after catalogue edit: %', v_detail;
  end if;
  if v_detail ->> 'variant' <> 'Standard' then
    raise exception 'Snapshot variant changed after catalogue edit: %', v_detail;
  end if;
  if v_detail ->> 'price' <> '2500' then
    raise exception 'Snapshot price changed after catalogue edit: %', v_detail;
  end if;

  -- Seller detail RPC returns snapshots, history, and customer contact.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  select public.get_seller_order_detail(v_accept_order) into v_detail;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_detail ->> 'customer_whatsapp' <> '+254712345678' then
    raise exception 'Expected normalized WhatsApp in detail, got %', v_detail ->> 'customer_whatsapp';
  end if;
  if pg_catalog.jsonb_array_length(v_detail -> 'history') < 4 then
    raise exception 'Expected full transition history in detail, got %', v_detail -> 'history';
  end if;
  if v_detail -> 'items' -> 0 ->> 'product_title' <> 'Phase8 Tracked ' || v_token then
    raise exception 'Detail snapshot title mismatch: %', v_detail -> 'items';
  end if;

  -- Member-only reference lookup follows the stored reference.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;
  select count(*) into v_count from public.get_order_by_reference(v_accept_ref);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_count <> 1 then raise exception 'Member reference lookup must find the order, got %', v_count; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  set local role authenticated;
  select count(*) into v_count from public.get_order_by_reference(v_accept_ref);
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_count <> 0 then raise exception 'Other seller must not resolve the reference, got %', v_count; end if;

  set local role anon;
  begin
    perform public.get_order_by_reference(v_accept_ref);
    raise exception 'Expected anonymous reference-lookup denial';
  exception when others then
    if sqlerrm not like '%permission denied%' then raise; end if;
  end;
  reset role;

  -- =========================================================================
  -- 15. Seller list: search, filters, pagination, shop scoping, counts
  -- =========================================================================
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-search-1-' || v_token, v_slug_a, 'Searchable ' || v_token || ' One', '0712000101', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_untracked, 'quantity', 1)), false
  );
  v_search_one := v_order_id;
  v_search_one_ref := v_order_ref;
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-search-2-' || v_token, v_slug_a, 'Searchable ' || v_token || ' Two', '0712000102', 'delivery',
    jsonb_build_object('area', 'Nakuru', 'notes', null),
    jsonb_build_array(jsonb_build_object('product_id', v_p_untracked, 'quantity', 1)), false
  );
  select * into v_order_id, v_order_ref, v_dummy_total, v_status
  from pg_temp.make_order(
    'phase8-search-3-' || v_token, v_slug_a, 'Searchable ' || v_token || ' Three', '0712000103', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_untracked, 'quantity', 1)), false
  );

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  v_row_count := 0; v_total_count := null;
  for v_rec in select * from public.list_seller_orders(v_shop_a, null, null, 'Searchable ' || v_token, null, null, 20, 0) loop
    v_row_count := v_row_count + 1;
    v_total_count := v_rec.total_count;
  end loop;
  if v_row_count <> 3 or v_total_count <> 3 then
    raise exception 'Name search must return 3 rows with total 3, got %/%', v_row_count, v_total_count;
  end if;

  v_row_count := 0;
  for v_rec in select * from public.list_seller_orders(v_shop_a, null, null, v_search_one_ref, null, null, 20, 0) loop
    v_row_count := v_row_count + 1;
  end loop;
  if v_row_count <> 1 then raise exception 'Reference search must return 1 row, got %', v_row_count; end if;

  v_row_count := 0;
  for v_rec in select * from public.list_seller_orders(v_shop_a, null, null, '712000101', null, null, 20, 0) loop
    v_row_count := v_row_count + 1;
  end loop;
  if v_row_count <> 1 then raise exception 'WhatsApp digit search must return 1 row, got %', v_row_count; end if;

  v_row_count := 0; v_total_count := null;
  for v_rec in select * from public.list_seller_orders(v_shop_a, 'pending', null, 'Searchable ' || v_token, null, null, 2, 0) loop
    v_row_count := v_row_count + 1;
    v_total_count := v_rec.total_count;
  end loop;
  if v_row_count <> 2 or v_total_count <> 3 then
    raise exception 'First page must be 2 of total 3, got %/%', v_row_count, v_total_count;
  end if;

  v_row_count := 0;
  for v_rec in select * from public.list_seller_orders(v_shop_a, 'pending', null, 'Searchable ' || v_token, null, null, 2, 2) loop
    v_row_count := v_row_count + 1;
  end loop;
  if v_row_count <> 1 then raise exception 'Second page must have 1 row, got %', v_row_count; end if;

  v_row_count := 0;
  for v_rec in select * from public.list_seller_orders(v_shop_a, null, 'delivery', 'Searchable ' || v_token, null, null, 20, 0) loop
    v_row_count := v_row_count + 1;
  end loop;
  if v_row_count <> 1 then raise exception 'Delivery filter must return 1 row, got %', v_row_count; end if;

  v_row_count := 0;
  for v_rec in select * from public.list_seller_orders(v_shop_a, null, null, 'Searchable ' || v_token, pg_catalog.now() + interval '1 day', null, 20, 0) loop
    v_row_count := v_row_count + 1;
  end loop;
  if v_row_count <> 0 then raise exception 'Future date-from filter must return 0 rows, got %', v_row_count; end if;

  v_pending_count := null;
  for v_rec in select * from public.get_seller_order_counts(v_shop_a) loop
    if v_rec.status = 'pending' then v_pending_count := v_rec.order_count; end if;
  end loop;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  select count(*) into v_count from public.orders where shop_id = v_shop_a and status = 'pending';
  if v_pending_count is distinct from v_count then
    raise exception 'Counts RPC pending % disagrees with table %', v_pending_count, v_count;
  end if;

  -- Shop B lists only its own orders.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  set local role authenticated;
  v_row_count := 0;
  for v_rec in select * from public.list_seller_orders(v_shop_b, null, null, 'B Buyer', null, null, 20, 0) loop
    v_row_count := v_row_count + 1;
    if v_rec.shop_id <> v_shop_b then raise exception 'Shop B list leaked another shop'; end if;
  end loop;
  if v_row_count <> 1 then raise exception 'Shop B search must return its 1 order, got %', v_row_count; end if;
  v_row_count := 0;
  for v_rec in select * from public.list_seller_orders(v_shop_b, null, null, 'Searchable ' || v_token, null, null, 20, 0) loop
    v_row_count := v_row_count + 1;
  end loop;
  if v_row_count <> 0 then raise exception 'Shop B must not see shop A search hits, got %', v_row_count; end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- References are unique across the shop's orders.
  select count(*), count(distinct order_reference) into v_count, v_events
  from public.orders where shop_id = v_shop_a;
  if v_count <> v_events then
    raise exception 'Order references must be unique (% vs %)', v_count, v_events;
  end if;

end $phase8$;

select 'PHASE8_OK' as phase8_result;

rollback;
