-- Phase 8/9 corrections: seller-wide orders, normalized WhatsApp search,
-- acceptance atomicity (Workstream C evidence), cancel-on-behalf
-- (Workstream D), and security audit checks E1-E6 (Workstream E).
--
-- Run the whole script in one execution from the staging administrative
-- connection. Test data is rolled back at the end. No schema changes, no
-- COMMIT. Requires migrations through 202612140003_phase89_corrections.sql.

begin;

create or replace function pg_temp.make_order_corr(
  p_key text, p_slug text, p_name text, p_phone text,
  p_method text, p_details jsonb, p_items jsonb, p_ack boolean default false
)
returns table (
  order_id uuid, order_reference text, total_minor bigint,
  status text, tracking_token text
)
language plpgsql
as $$
begin
  set local role anon;
  return query select * from public.create_order(
    p_key, p_slug, p_name, p_phone, p_method, p_details, p_items, p_ack
  );
  reset role;
end;
$$;

create or replace function pg_temp.sign_in_corr(p_user uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_user::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end;
$$;

create or replace function pg_temp.sign_out_corr()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
end;
$$;

create or replace function pg_temp.admin_corr()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  reset role;
end;
$$;

do $corr$
declare
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_account_a uuid;
  v_account_b uuid;
  v_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_category uuid := gen_random_uuid();
  v_shop_a1 uuid := gen_random_uuid();
  v_shop_a2 uuid := gen_random_uuid();
  v_shop_b uuid := gen_random_uuid();
  v_slug_a1 text;
  v_slug_a2 text;
  v_slug_b text;
  v_p_alpha uuid := gen_random_uuid();
  v_p_beta uuid := gen_random_uuid();
  v_p_a2 uuid := gen_random_uuid();
  v_p_b uuid := gen_random_uuid();
  v_o1 uuid; v_o1_ref text; v_o1_token text;
  v_o2 uuid; v_o2_ref text; v_o2_token text;
  v_o3 uuid; v_o3_ref text; v_o3_token text;
  v_o4 uuid; v_o4_ref text; v_o4_token text;
  v_oc uuid; v_oc_ref text; v_oc_token text;
  v_od uuid; v_od_ref text; v_od_token text;
  v_oe uuid; v_oe_ref text; v_oe_token text;
  v_of uuid; v_of_ref text; v_of_token text;
  v_dummy bigint; v_status2 text;
  v_count bigint; v_count2 bigint; v_qty integer; v_qty2 integer;
  v_err text; v_state text;
  v_hash text;
  v_variant text;
  v_detail jsonb;
  v_tracking jsonb;
  v_result jsonb;
  v_report_id uuid;
  v_first uuid; v_second uuid;
  v_table text;
  v_fn text;
  v_found integer;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  v_slug_a1 := 'corr-a1-' || v_token;
  v_slug_a2 := 'corr-a2-' || v_token;
  v_slug_b := 'corr-b-' || v_token;

  insert into auth.users (id, email, aud, role)
  values
    (v_user_a, 'corr-a-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_b, 'corr-b-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account_a from public.seller_accounts where owner_profile_id = v_user_a;
  select id into v_account_b from public.seller_accounts where owner_profile_id = v_user_b;
  if v_account_a is null or v_account_b is null then
    raise exception 'Phase 2 did not create isolated seller accounts.';
  end if;

  update public.seller_accounts
  set trial_started_at = pg_catalog.now()
  where id in (v_account_a, v_account_b);

  insert into public.platform_categories (id, name, slug, sort_order, is_active)
  values (v_category, 'Corr Category ' || v_token, 'corr-category-' || v_token, 0, true);

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods) values
    (v_shop_a1, v_account_a, 'Corr Alpha Shop ' || v_token, v_slug_a1, 'published', 'Shop A1', '{"delivery": true, "collection": true}'::jsonb),
    (v_shop_a2, v_account_a, 'Corr Beta Shop ' || v_token, v_slug_a2, 'published', 'Shop A2', '{"delivery": true, "collection": true}'::jsonb),
    (v_shop_b, v_account_b, 'Corr Other Shop ' || v_token, v_slug_b, 'published', 'Shop B', '{"delivery": true, "collection": true}'::jsonb);

  insert into public.products (id, shop_id, title, description, price_minor, platform_category_id, status) values
    (v_p_alpha, v_shop_a1, 'Corr Widget Alpha ' || v_token, 'Alpha', 2000, v_category, 'published'),
    (v_p_beta, v_shop_a1, 'Corr Widget Beta ' || v_token, 'Beta', 3000, v_category, 'published'),
    (v_p_a2, v_shop_a2, 'Corr A2 Product ' || v_token, 'A2', 1500, null, 'published'),
    (v_p_b, v_shop_b, 'Corr B Product ' || v_token, 'B', 4000, null, 'published');

  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers) values
    (gen_random_uuid(), v_shop_a1, v_p_alpha, null, true, 10, true),
    (gen_random_uuid(), v_shop_a1, v_p_beta, null, true, 2, true),
    (gen_random_uuid(), v_shop_a2, v_p_a2, null, false, null, false),
    (gen_random_uuid(), v_shop_b, v_p_b, null, true, 5, true);

  select * into v_o1, v_o1_ref, v_dummy, v_status2, v_o1_token
  from pg_temp.make_order_corr(
    'corr-o1-' || v_token, v_slug_a1, 'Jane Muthoni', '0712345678', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_alpha, 'quantity', 2)), false
  );
  select * into v_o2, v_o2_ref, v_dummy, v_status2, v_o2_token
  from pg_temp.make_order_corr(
    'corr-o2-' || v_token, v_slug_a1, 'Peter Otieno', '0110123456', 'collection', null,
    jsonb_build_array(
      jsonb_build_object('product_id', v_p_beta, 'quantity', 1),
      jsonb_build_object('product_id', v_p_alpha, 'quantity', 1)
    ), false
  );
  select * into v_o3, v_o3_ref, v_dummy, v_status2, v_o3_token
  from pg_temp.make_order_corr(
    'corr-o3-' || v_token, v_slug_a2, 'Mary Wanjiku', '0733000222', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_a2, 'quantity', 1)), false
  );
  select * into v_o4, v_o4_ref, v_dummy, v_status2, v_o4_token
  from pg_temp.make_order_corr(
    'corr-o4-' || v_token, v_slug_b, 'David Kamau', '0744000333', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_b, 'quantity', 1)), false
  );
  select * into v_oc, v_oc_ref, v_dummy, v_status2, v_oc_token
  from pg_temp.make_order_corr(
    'corr-oc-' || v_token, v_slug_a1, 'Multi Buyer', '0755000666', 'collection', null,
    jsonb_build_array(
      jsonb_build_object('product_id', v_p_alpha, 'quantity', 1),
      jsonb_build_object('product_id', v_p_beta, 'quantity', 2)
    ), false
  );
  select * into v_od, v_od_ref, v_dummy, v_status2, v_od_token
  from pg_temp.make_order_corr(
    'corr-od-' || v_token, v_slug_a1, 'Cancel Caller', '0766000777', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_alpha, 'quantity', 1)), false
  );
  select * into v_oe, v_oe_ref, v_dummy, v_status2, v_oe_token
  from pg_temp.make_order_corr(
    'corr-oe-' || v_token, v_slug_a1, 'Recorded Caller', '0777000888', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_alpha, 'quantity', 1)), false
  );
  select * into v_of, v_of_ref, v_dummy, v_status2, v_of_token
  from pg_temp.make_order_corr(
    'corr-of-' || v_token, v_slug_a2, 'Pending Cancel', '0788000999', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_a2, 'quantity', 1)), false
  );

  -- =========================================================================
  -- A. Seller-wide aggregation, shop filter, forged shop, pagination
  -- =========================================================================
  perform pg_temp.sign_in_corr(v_user_a);

  select count(*) into v_count
  from public.list_seller_orders_all(
    p_shop_id => null, p_status => 'pending', p_limit => 100, p_offset => 0
  ) where order_id in (v_o1, v_o2, v_o3, v_oc, v_od, v_oe, v_of);
  if v_count <> 7 then
    raise exception 'A1: seller-wide list must aggregate both shops (7 own pending orders), got %.', v_count;
  end if;

  select count(*) into v_count
  from public.list_seller_orders_all(
    p_shop_id => null, p_limit => 100, p_offset => 0
  ) where order_id = v_o4;
  if v_count <> 0 then
    raise exception 'A1: seller-wide list leaked another seller''s order.';
  end if;

  select count(*) into v_count
  from public.list_seller_orders_all(
    p_shop_id => v_shop_a2, p_limit => 100, p_offset => 0
  ) where order_id in (v_o1, v_oc, v_od, v_oe);
  if v_count <> 0 then raise exception 'A2: shop filter leaked A1 orders into A2 scope.'; end if;
  select count(*) into v_count
  from public.list_seller_orders_all(
    p_shop_id => v_shop_a2, p_limit => 100, p_offset => 0
  ) where order_id = v_o3;
  if v_count <> 1 then raise exception 'A2: shop filter must include the selected shop''s orders.'; end if;

  -- Per-row shop name is present for the seller-wide view.
  select count(*) into v_count
  from public.list_seller_orders_all(p_shop_id => null, p_limit => 100, p_offset => 0)
  where order_id = v_o3 and position('Corr Beta Shop' in shop_name) > 0;
  if v_count <> 1 then raise exception 'A: seller-wide rows must carry shop_name.'; end if;

  -- Counts mirror membership scope.
  select order_count into v_count from public.get_seller_order_counts_all(null) where status = 'pending';
  if v_count <> 7 then raise exception 'A: seller-wide pending count must be 7, got %.', v_count; end if;
  select order_count into v_count from public.get_seller_order_counts_all(v_shop_a2) where status = 'pending';
  if v_count <> 2 then raise exception 'A: shop-scoped pending count for A2 must be 2, got %.', v_count; end if;

  -- Forged shop id (another seller's shop) is denied server-side.
  v_err := null; v_state := null;
  begin
    perform public.list_seller_orders_all(p_shop_id => v_shop_b, p_limit => 10, p_offset => 0);
  exception when others then
    v_err := sqlerrm; get stacked diagnostics v_state = returned_sqlstate;
  end;
  if v_err is null then raise exception 'A3: forged shop id must be denied.'; end if;
  if v_state is distinct from '42501' then
    raise exception 'A3: forged shop id must raise 42501, got % (%).', v_state, v_err;
  end if;

  v_err := null; v_state := null;
  begin
    perform public.get_seller_order_counts_all(v_shop_b);
  exception when others then
    v_err := sqlerrm; get stacked diagnostics v_state = returned_sqlstate;
  end;
  if v_state is distinct from '42501' then
    raise exception 'A3: forged counts shop must raise 42501, got % (%).', v_state, v_err;
  end if;

  -- Bounded pagination: pages do not overlap and total_count is stable.
  select order_id into v_first from public.list_seller_orders_all(
    p_shop_id => null, p_status => 'pending', p_limit => 1, p_offset => 0
  );
  select order_id into v_second from public.list_seller_orders_all(
    p_shop_id => null, p_status => 'pending', p_limit => 1, p_offset => 1
  );
  if v_first is null or v_second is null or v_first = v_second then
    raise exception 'A4: consecutive pages must return distinct rows.';
  end if;
  select count(*) into v_count from public.list_seller_orders_all(
    p_shop_id => null, p_status => 'pending', p_limit => 1, p_offset => 0
  );
  if v_count <> 1 then raise exception 'A4: limit must bound the page.'; end if;

  -- Cross-seller detail access denied.
  v_err := null; v_state := null;
  begin
    perform public.get_seller_order_detail(v_o4);
  exception when others then
    v_err := sqlerrm; get stacked diagnostics v_state = returned_sqlstate;
  end;
  if v_err is null then raise exception 'A5/E1: cross-seller order detail must be denied.'; end if;

  -- =========================================================================
  -- B. Normalized WhatsApp search + product title search
  -- =========================================================================
  foreach v_variant in array array[
    '0712345678', '+254712345678', '254712345678', '+254 712 345 678',
    '0712 345 678', '712345678', '(0712) 345-678'
  ]
  loop
    select count(*) into v_count
    from public.list_seller_orders_all(
      p_shop_id => null, p_search => v_variant, p_limit => 100, p_offset => 0
    ) where order_id = v_o1;
    if v_count <> 1 then
      raise exception 'B: WhatsApp variant % must find order stored via 07... normalization.', v_variant;
    end if;
  end loop;

  -- 01... local form normalizes to the same stored +254 number.
  select count(*) into v_count
  from public.list_seller_orders_all(
    p_shop_id => null, p_search => '0110123456', p_limit => 100, p_offset => 0
  ) where order_id = v_o2;
  if v_count <> 1 then raise exception 'B: 01... variant must find its order.'; end if;
  select count(*) into v_count
  from public.list_seller_orders_all(
    p_shop_id => null, p_search => '+254110123456', p_limit => 100, p_offset => 0
  ) where order_id = v_o2;
  if v_count <> 1 then raise exception 'B: +254 for an 01... order must match.'; end if;

  -- Shop-scoped list benefits from the same normalization.
  select count(*) into v_count
  from public.list_seller_orders(
    v_shop_a1, null, null, '0712345678', null, null, 100, 0
  ) where order_id = v_o1;
  if v_count <> 1 then raise exception 'B: shop list must normalize WhatsApp search.'; end if;

  -- Unrelated number matches nothing.
  select count(*) into v_count
  from public.list_seller_orders_all(
    p_shop_id => null, p_search => '0799999999', p_limit => 100, p_offset => 0
  );
  if v_count <> 0 then raise exception 'B: unrelated WhatsApp search must return no rows.'; end if;

  -- Product title search (snapshot title).
  select count(*) into v_count
  from public.list_seller_orders_all(
    p_shop_id => null, p_search => 'Widget Beta ' || v_token, p_limit => 100, p_offset => 0
  ) where order_id = v_o2;
  if v_count <> 1 then raise exception 'B: product-title search must find the multi-item order.'; end if;
  select count(*) into v_count
  from public.list_seller_orders_all(
    p_shop_id => null, p_search => 'Widget Beta ' || v_token, p_limit => 100, p_offset => 0
  ) where order_id = v_o1;
  if v_count <> 0 then raise exception 'B: product-title search must not overmatch.'; end if;

  -- =========================================================================
  -- C. Acceptance atomicity evidence (DB transaction behaviour)
  -- =========================================================================
  -- v_oc needs Alpha x1 (stock 10) + Beta x2; Beta stock was 2 at checkout
  -- (create_order validates availability) and has since dropped to 1,
  -- simulating an intervening sale/edit. Acceptance must fail atomically:
  -- order stays pending, no stock moves, no accepted history.
  perform pg_temp.admin_corr();
  update public.inventory_items set quantity_on_hand = 1 where product_id = v_p_beta;
  perform pg_temp.sign_in_corr(v_user_a);
  v_err := null;
  begin
    perform public.accept_order(v_oc);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'C: acceptance with insufficient Beta stock must fail.'; end if;

  perform pg_temp.admin_corr();
  select status into v_status2 from public.orders where id = v_oc;
  if v_status2 <> 'pending' then
    raise exception 'C: failed acceptance must leave the order pending (DB defect), got %.', v_status2;
  end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_alpha;
  select quantity_on_hand into v_qty2 from public.inventory_items where product_id = v_p_beta;
  if v_qty <> 10 or v_qty2 <> 1 then
    raise exception 'C: failed acceptance must not deduct any stock (Alpha=%, Beta=%).', v_qty, v_qty2;
  end if;
  select count(*) into v_count from public.order_status_history
  where order_id = v_oc and new_status = 'accepted';
  if v_count <> 0 then raise exception 'C: failed acceptance must not write accepted history.'; end if;
  perform pg_temp.sign_in_corr(v_user_a);

  -- Replenish Beta and retry: acceptance now succeeds exactly once.
  perform pg_temp.admin_corr();
  update public.inventory_items set quantity_on_hand = 3 where product_id = v_p_beta;
  perform pg_temp.sign_in_corr(v_user_a);
  perform public.accept_order(v_oc);
  perform pg_temp.admin_corr();
  select status into v_status2 from public.orders where id = v_oc;
  if v_status2 <> 'accepted' then raise exception 'C: replenished acceptance must succeed.'; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_alpha;
  select quantity_on_hand into v_qty2 from public.inventory_items where product_id = v_p_beta;
  if v_qty <> 9 or v_qty2 <> 1 then
    raise exception 'C: successful acceptance must deduct all items (Alpha=%, Beta=%).', v_qty, v_qty2;
  end if;
  perform pg_temp.sign_in_corr(v_user_a);

  v_err := null;
  begin
    perform public.accept_order(v_oc);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'C: second acceptance must be refused.'; end if;
  perform pg_temp.admin_corr();
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_alpha;
  if v_qty <> 9 then raise exception 'C: refused re-acceptance must not deduct again.'; end if;
  select count(*) into v_count from public.order_status_history
  where order_id = v_oc and new_status = 'accepted';
  if v_count <> 1 then raise exception 'C: exactly one accepted history row must exist.'; end if;
  perform pg_temp.sign_in_corr(v_user_a);

  -- =========================================================================
  -- D. Cancel on behalf of customer
  -- =========================================================================
  -- Reason validation first (order stays pending).
  v_err := null;
  begin
    perform public.cancel_order(v_o1, '   ');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'D: blank cancellation reason must be refused.'; end if;
  v_err := null;
  begin
    perform public.cancel_order(v_o1, pg_catalog.repeat('x', 501));
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'D: over-long cancellation reason must be refused.'; end if;
  perform pg_temp.admin_corr();
  select status into v_status2 from public.orders where id = v_o1;
  if v_status2 <> 'pending' then raise exception 'D: refused cancellation must not change status.'; end if;
  perform pg_temp.sign_in_corr(v_user_a);

  -- Pending order: direct cancel-on-behalf, seller history, no stock effect.
  perform public.cancel_order(v_of, 'Customer asked by phone to cancel');
  perform pg_temp.admin_corr();
  select status into v_status2 from public.orders where id = v_of;
  if v_status2 <> 'cancelled' then raise exception 'D: pending cancel-on-behalf must land in cancelled.'; end if;
  select count(*) into v_count from public.order_status_history
  where order_id = v_of and previous_status = 'pending' and new_status = 'cancelled'
    and actor_kind = 'seller' and note = 'Customer asked by phone to cancel';
  if v_count <> 1 then raise exception 'D: pending cancel must write exactly one seller history row with reason.'; end if;
  perform pg_temp.sign_in_corr(v_user_a);

  -- Accepted order + customer tracking request -> seller cancels directly.
  perform public.accept_order(v_od);
  perform pg_temp.admin_corr();
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_alpha;
  if v_qty <> 8 then raise exception 'D setup: acceptance of oD must deduct Alpha to 8, got %.', v_qty; end if;

  perform pg_temp.sign_out_corr();
  v_result := public.request_tracking_cancellation(v_od_token, 'Please cancel, plans changed');
  perform pg_temp.admin_corr();
  select status into v_status2 from public.orders where id = v_od;
  if v_status2 <> 'cancellation_requested' then
    raise exception 'D: customer tracking request must land in cancellation_requested, got %.', v_status2;
  end if;
  perform pg_temp.sign_in_corr(v_user_a);

  perform public.cancel_order(v_od, 'Customer confirmed cancellation by WhatsApp');
  perform pg_temp.admin_corr();
  select status into v_status2 from public.orders where id = v_od;
  if v_status2 <> 'cancelled' then raise exception 'D: direct cancel from cancellation_requested must land in cancelled.'; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_alpha;
  if v_qty <> 9 then raise exception 'D: deducted stock must be restored exactly once (Alpha=%).', v_qty; end if;
  select count(*) into v_count from public.order_status_history
  where order_id = v_od and previous_status = 'cancellation_requested' and new_status = 'cancelled';
  if v_count <> 1 then raise exception 'D: direct resolution must write exactly one cancellation history row.'; end if;
  select count(*) into v_count from public.order_status_history
  where order_id = v_od and new_status = 'cancelled';
  if v_count <> 1 then raise exception 'D: no duplicate cancelled history rows allowed.'; end if;
  perform pg_temp.sign_in_corr(v_user_a);

  v_err := null;
  begin
    perform public.cancel_order(v_od, 'again');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'D: cancelling a cancelled order must be refused.'; end if;
  perform pg_temp.admin_corr();
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_alpha;
  if v_qty <> 9 then raise exception 'D: refused re-cancel must not restore stock twice.'; end if;
  perform pg_temp.sign_in_corr(v_user_a);

  -- Seller-recorded cancellation request also resolves directly.
  perform public.accept_order(v_oe);
  perform public.request_order_cancellation(v_oe, 'Customer asked in person');
  perform public.cancel_order(v_oe, 'Customer confirmed in person');
  perform pg_temp.admin_corr();
  select status into v_status2 from public.orders where id = v_oe;
  if v_status2 <> 'cancelled' then raise exception 'D: recorded-request order must cancel directly.'; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p_alpha;
  if v_qty <> 9 then raise exception 'D: oE stock must be restored exactly once (Alpha=%).', v_qty; end if;
  perform pg_temp.sign_in_corr(v_user_a);

  -- Cross-seller cancel denied.
  perform pg_temp.sign_in_corr(v_user_b);
  v_err := null; v_state := null;
  begin
    perform public.cancel_order(v_o1, 'not my order');
  exception when others then
    v_err := sqlerrm; get stacked diagnostics v_state = returned_sqlstate;
  end;
  if v_err is null then raise exception 'D/E1: cross-seller cancel must be denied.'; end if;
  perform pg_temp.sign_in_corr(v_user_a);

  -- =========================================================================
  -- E. Security audit evidence
  -- =========================================================================
  -- E2: no direct anon/authenticated table access to order data.
  foreach v_table in array array[
    'public.orders', 'public.order_items', 'public.order_status_history',
    'public.order_tracking_tokens', 'public.tracking_attempt_limits',
    'public.order_issue_reports'
  ]
  loop
    if has_table_privilege('anon', v_table, 'SELECT') then
      raise exception 'E2: anon must have no SELECT on %.', v_table;
    end if;
    -- order_issue_reports intentionally grants authenticated SELECT behind
    -- an RLS policy scoped by is_shop_member(shop_id) (writes via RPC only);
    -- every other order table must deny direct authenticated reads outright.
    if v_table <> 'public.order_issue_reports'
       and has_table_privilege('authenticated', v_table, 'SELECT') then
      raise exception 'E2: authenticated must have no direct SELECT on %.', v_table;
    end if;
    if has_table_privilege('anon', v_table, 'INSERT') or has_table_privilege('anon', v_table, 'UPDATE')
       or has_table_privilege('anon', v_table, 'DELETE') then
      raise exception 'E2: anon must have no DML on %.', v_table;
    end if;
    if has_table_privilege('authenticated', v_table, 'INSERT')
       or has_table_privilege('authenticated', v_table, 'UPDATE')
       or has_table_privilege('authenticated', v_table, 'DELETE') then
      raise exception 'E2: authenticated must have no DML on %.', v_table;
    end if;
  end loop;

  -- order_issue_reports: RLS on, member-select policy present.
  select count(*) into v_count
  from pg_catalog.pg_policies as pol
  where pol.schemaname = 'public' and pol.tablename = 'order_issue_reports'
    and pol.qual like '%is_shop_member%';
  if v_count <> 1 then
    raise exception 'E2: order_issue_reports must have exactly one is_shop_member SELECT policy.';
  end if;
  select case when c.relrowsecurity then 1 else 0 end into v_found from pg_catalog.pg_class as c
  join pg_catalog.pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'order_issue_reports';
  if v_found is distinct from 1 then
    raise exception 'E2: order_issue_reports must have RLS enabled.';
  end if;

  -- E6: internal helpers not callable by ordinary roles.
  if has_function_privilege('authenticated', 'public.restore_order_stock(uuid)', 'EXECUTE') then
    raise exception 'E6: restore_order_stock must not be callable by authenticated.';
  end if;
  if has_function_privilege('authenticated', 'public.record_order_status_history(uuid, uuid, text, text, uuid, text)', 'EXECUTE') then
    raise exception 'E6: record_order_status_history must not be callable by authenticated.';
  end if;
  if has_function_privilege('anon', 'public.list_seller_orders_all(uuid, text, text, text, timestamp with time zone, timestamp with time zone, integer, integer)', 'EXECUTE') then
    raise exception 'E6: anon must not execute seller-wide list.';
  end if;
  if has_function_privilege('anon', 'public.cancel_order(uuid, text)', 'EXECUTE') then
    raise exception 'E6: anon must not execute cancel_order.';
  end if;
  if has_function_privilege('authenticated', 'public.list_seller_orders_all(uuid, text, text, text, timestamp with time zone, timestamp with time zone, integer, integer)', 'EXECUTE') = false then
    raise exception 'E6: authenticated seller must execute list_seller_orders_all.';
  end if;

  -- E6: every Phase 8/9 + corrections RPC is SECURITY DEFINER with pinned search_path.
  select count(*) into v_count
  from pg_catalog.pg_proc as p
  join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'accept_order', 'reject_order', 'transition_order_status',
      'request_order_cancellation', 'reject_order_cancellation',
      'approve_order_cancellation', 'cancel_order',
      'list_seller_orders', 'list_seller_orders_all',
      'get_seller_order_counts', 'get_seller_order_counts_all',
      'get_seller_order_detail', 'get_tracking_order',
      'confirm_tracking_receipt', 'request_tracking_cancellation',
      'submit_tracking_issue', 'issue_order_tracking_token',
      'reissue_order_tracking_token', 'revoke_order_tracking_token',
      'get_order_tracking_status', 'set_order_issue_report_status'
    )
    and not (
      p.prosecdef
      and p.proconfig is not null
      and p.proconfig::text like '%search_path=%'
    );
  if v_count <> 0 then
    raise exception 'E6: % RPCs are not DEFINER/search_path pinned.', v_count;
  end if;

  -- E3/E4/E5: public tracking surface.
  perform pg_temp.sign_out_corr();
  v_tracking := public.get_tracking_order(v_o1_ref);
  if v_tracking is not null then
    raise exception 'E3: order reference alone must not act as a tracking credential.';
  end if;
  v_tracking := public.get_tracking_order(v_o1_token);
  if v_tracking is null then raise exception 'E4: valid token must resolve the public tracking view.'; end if;
  v_hash := encode(sha256(convert_to(v_o1_token, 'UTF8')), 'hex');
  if position(v_o1_token in v_tracking::text) > 0 then
    raise exception 'E4: raw token must not appear in the public tracking payload.';
  end if;
  if position(v_hash in v_tracking::text) > 0 then
    raise exception 'E4: token hash must not appear in the public tracking payload.';
  end if;
  if position('+254712345678' in v_tracking::text) > 0 then
    raise exception 'E5: customer WhatsApp must not appear in the public tracking payload.';
  end if;
  if position('seller_account' in v_tracking::text) > 0
     or position('token_hash' in v_tracking::text) > 0 then
    raise exception 'E5: internal identifiers must not appear in the public tracking payload.';
  end if;

  -- Issue report via token; ownership enforced on seller handling.
  v_result := public.submit_tracking_issue(
    v_o1_token, 'damaged', 'Box arrived crushed', 'corr-issue-key-001'
  );
  perform pg_temp.admin_corr();
  select id into v_report_id from public.order_issue_reports where order_id = v_o1 limit 1;
  if v_report_id is null then raise exception 'E: issue report must be persisted for the order.'; end if;

  perform pg_temp.sign_in_corr(v_user_b);
  -- RLS behavioral check: B cannot even read A's report row directly.
  select count(*) into v_count from public.order_issue_reports where id = v_report_id;
  if v_count <> 0 then raise exception 'E1: RLS must hide other sellers'' issue reports.'; end if;
  v_err := null;
  begin
    perform public.set_order_issue_report_status(v_report_id, 'reviewed', 'mine now');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'E1: cross-seller issue-report handling must be denied.'; end if;

  perform pg_temp.sign_in_corr(v_user_a);
  select count(*) into v_count from public.order_issue_reports where id = v_report_id;
  if v_count <> 1 then raise exception 'E1: owning seller must read own issue reports via RLS.'; end if;
  perform public.set_order_issue_report_status(v_report_id, 'reviewed', 'Seller reviewed the report');
  perform pg_temp.admin_corr();
  select status into v_status2 from public.order_issue_reports where id = v_report_id;
  if v_status2 <> 'reviewed' then raise exception 'E: owning seller must be able to handle the report.'; end if;
  perform pg_temp.sign_in_corr(v_user_a);

  -- E4: seller detail payload carries no raw token or hash.
  v_detail := public.get_seller_order_detail(v_o1);
  if position(v_o1_token in v_detail::text) > 0 then
    raise exception 'E4: raw token must not appear in seller order detail.';
  end if;
  if position(v_hash in v_detail::text) > 0 then
    raise exception 'E4: token hash must not appear in seller order detail.';
  end if;
  if not (v_detail ? 'tracking') or not (v_detail ? 'issue_reports') then
    raise exception 'E: seller detail must include tracking summary and issue reports.';
  end if;

  -- E4: seller-wide list rows carry no token material.
  select count(*) into v_count
  from public.list_seller_orders_all(p_shop_id => null, p_search => '0712345678', p_limit => 10, p_offset => 0)
  where position(v_o1_token in concat(order_id::text, order_reference, customer_name, customer_whatsapp)) > 0;
  if v_count <> 0 then raise exception 'E4: list rows must not contain token material.'; end if;

  perform pg_temp.sign_out_corr();

  raise notice 'PHASE89_CORRECTIONS_OK';
end;
$corr$;

rollback;
