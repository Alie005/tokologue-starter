-- Phase 8/9 remediation: tracking action eligibility matrix (A),
-- seller issue-report visibility (B), cancellation-request transitions (C),
-- formatted/partial WhatsApp search (D), and public payload hygiene (G).
--
-- Run in one execution from the staging administrative connection.
-- Requires migrations through 202612140004_phase89_remediation.sql.
-- All test data is rolled back.

begin;

create or replace function pg_temp.make_order_rem(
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

create or replace function pg_temp.sign_in_rem(p_user uuid)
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

create or replace function pg_temp.sign_out_rem()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
end;
$$;

create or replace function pg_temp.admin_rem()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  reset role;
end;
$$;

do $rem$
declare
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_account_a uuid;
  v_account_b uuid;
  v_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_category uuid := gen_random_uuid();
  v_shop_a uuid := gen_random_uuid();
  v_shop_b uuid := gen_random_uuid();
  v_slug_a text;
  v_slug_b text;
  v_p uuid := gen_random_uuid();
  v_p_b uuid := gen_random_uuid();
  v_o1 uuid; v_o1_ref text; v_o1_token text;
  v_o2 uuid; v_o2_ref text; v_o2_token text;
  v_dummy bigint; v_status2 text;
  v_count bigint; v_qty integer;
  v_err text;
  v_variant text;
  v_detail jsonb;
  v_tracking jsonb;
  v_result jsonb;
  v_report_id uuid;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  v_slug_a := 'rem-a-' || v_token;
  v_slug_b := 'rem-b-' || v_token;

  insert into auth.users (id, email, aud, role)
  values
    (v_user_a, 'rem-a-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_b, 'rem-b-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account_a from public.seller_accounts where owner_profile_id = v_user_a;
  select id into v_account_b from public.seller_accounts where owner_profile_id = v_user_b;
  update public.seller_accounts set trial_started_at = pg_catalog.now()
  where id in (v_account_a, v_account_b);

  insert into public.platform_categories (id, name, slug, sort_order, is_active)
  values (v_category, 'Rem Category ' || v_token, 'rem-category-' || v_token, 0, true);

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods) values
    (v_shop_a, v_account_a, 'Rem Shop ' || v_token, v_slug_a, 'published', 'Shop A', '{"delivery": true, "collection": true}'::jsonb),
    (v_shop_b, v_account_b, 'Rem Other Shop ' || v_token, v_slug_b, 'published', 'Shop B', '{"delivery": true, "collection": true}'::jsonb);

  insert into public.products (id, shop_id, title, description, price_minor, platform_category_id, status) values
    (v_p, v_shop_a, 'Rem Widget ' || v_token, 'Widget', 2000, v_category, 'published'),
    (v_p_b, v_shop_b, 'Rem B Widget ' || v_token, 'B Widget', 2000, null, 'published');

  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers) values
    (gen_random_uuid(), v_shop_a, v_p, null, true, 10, true),
    (gen_random_uuid(), v_shop_b, v_p_b, null, true, 5, true);

  select * into v_o1, v_o1_ref, v_dummy, v_status2, v_o1_token
  from pg_temp.make_order_rem(
    'rem-o1-' || v_token, v_slug_a, 'Jane Muthoni', '0712345678', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), false
  );
  select * into v_o2, v_o2_ref, v_dummy, v_status2, v_o2_token
  from pg_temp.make_order_rem(
    'rem-o2-' || v_token, v_slug_a, 'Peter Otieno', '0110123456', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), false
  );

  -- =========================================================================
  -- A. Tracking action eligibility matrix (direct RPC attempts as anon)
  -- =========================================================================
  -- Pending: receipt confirmation refused; issue report accepted (any stage,
  -- no status change); duplicate submission key creates no second row.
  v_err := null;
  begin
    perform public.confirm_tracking_receipt(v_o1_token);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'A: receipt confirmation must be refused while Pending.'; end if;

  v_result := public.submit_tracking_issue(v_o1_token, 'incorrect_items', 'Wrong item was packed', 'rem-issue-key-001');
  if (v_result ->> 'duplicate')::boolean then raise exception 'A/B: first issue submission must insert.'; end if;
  v_result := public.submit_tracking_issue(v_o1_token, 'incorrect_items', 'Wrong item was packed', 'rem-issue-key-001');
  if not (v_result ->> 'duplicate')::boolean then raise exception 'A/B: duplicate submission key must be acknowledged as duplicate.'; end if;
  perform pg_temp.admin_rem();
  select count(*) into v_count from public.order_issue_reports where order_id = v_o1;
  if v_count <> 1 then raise exception 'A/B: duplicate submission must not create a second report.'; end if;
  select status into v_status2 from public.orders where id = v_o1;
  if v_status2 <> 'pending' then raise exception 'A: issue reporting must not change order status.'; end if;
  select id into v_report_id from public.order_issue_reports where order_id = v_o1 limit 1;
  perform pg_temp.sign_out_rem();

  -- Accepted: receipt still refused.
  perform pg_temp.sign_in_rem(v_user_a);
  perform public.accept_order(v_o1);
  perform pg_temp.sign_out_rem();
  v_err := null;
  begin
    perform public.confirm_tracking_receipt(v_o1_token);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'A: receipt confirmation must be refused while Accepted.'; end if;

  -- Customer requests cancellation (Accepted eligible) -> cancellation_requested.
  v_result := public.request_tracking_cancellation(v_o1_token, 'Please cancel');
  perform pg_temp.admin_rem();
  select status into v_status2 from public.orders where id = v_o1;
  if v_status2 <> 'cancellation_requested' then
    raise exception 'A/C: tracking cancellation request must land in cancellation_requested, got %.', v_status2;
  end if;
  perform pg_temp.sign_out_rem();

  -- Receipt refused while cancellation_requested; repeat request idempotent.
  v_err := null;
  begin
    perform public.confirm_tracking_receipt(v_o1_token);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'A: receipt confirmation must be refused while Cancellation requested.'; end if;
  v_result := public.request_tracking_cancellation(v_o1_token, 'Please cancel');
  perform pg_temp.admin_rem();
  select status into v_status2 from public.orders where id = v_o1;
  if v_status2 <> 'cancellation_requested' then raise exception 'A: duplicate cancellation request must be a no-op.'; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p;
  if v_qty <> 9 then raise exception 'C: requests must not restore stock (qty=%).', v_qty; end if;

  -- C: seller rejects the request -> back to Accepted, no stock restored.
  perform pg_temp.sign_in_rem(v_user_a);
  perform public.reject_order_cancellation(v_o1, 'Seller will still fulfil');
  perform pg_temp.admin_rem();
  select status into v_status2 from public.orders where id = v_o1;
  if v_status2 <> 'accepted' then raise exception 'C: rejected request must return to Accepted, got %.', v_status2; end if;
  select quantity_on_hand into v_qty from public.inventory_items where product_id = v_p;
  if v_qty <> 9 then raise exception 'C: rejecting a request must not restore stock.'; end if;
  perform pg_temp.sign_out_rem();

  -- Ready for collection: receipt confirmation succeeds exactly once.
  perform pg_temp.sign_in_rem(v_user_a);
  perform public.transition_order_status(v_o1, 'processing', null);
  perform public.transition_order_status(v_o1, 'ready_for_collection', null);
  perform pg_temp.sign_out_rem();
  v_result := public.confirm_tracking_receipt(v_o1_token);
  if (v_result ->> 'already_completed')::boolean then raise exception 'A: first receipt confirmation must transition.'; end if;
  v_result := public.confirm_tracking_receipt(v_o1_token);
  if not (v_result ->> 'already_completed')::boolean then raise exception 'A: repeat receipt confirmation must be idempotent.'; end if;
  perform pg_temp.admin_rem();
  select status into v_status2 from public.orders where id = v_o1;
  if v_status2 <> 'completed' then raise exception 'A: confirmed order must be Completed.'; end if;
  select count(*) into v_count from public.order_status_history
  where order_id = v_o1 and new_status = 'completed' and actor_kind = 'customer';
  if v_count <> 1 then raise exception 'A: exactly one customer completion history row must exist.'; end if;

  -- Cancelled/completed order: cancellation request refused by backend.
  perform pg_temp.sign_out_rem();
  v_err := null;
  begin
    perform public.request_tracking_cancellation(v_o1_token, 'too late');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'A: cancellation request on Completed must be refused.'; end if;
  perform pg_temp.admin_rem();
  select status into v_status2 from public.orders where id = v_o1;
  if v_status2 <> 'completed' then raise exception 'A: refused cancellation request must not change status.'; end if;

  -- =========================================================================
  -- B. Seller visibility of issue reports (payload content + note flow)
  -- =========================================================================
  perform pg_temp.sign_in_rem(v_user_a);
  v_detail := public.get_seller_order_detail(v_o1);
  if jsonb_array_length(coalesce(v_detail -> 'issue_reports', '[]'::jsonb)) <> 1 then
    raise exception 'B: seller detail must contain the submitted issue report.';
  end if;
  if (v_detail -> 'issue_reports' -> 0 ->> 'description') <> 'Wrong item was packed' then
    raise exception 'B: seller detail must carry the customer description.';
  end if;
  if (v_detail -> 'issue_reports' -> 0 ->> 'category') <> 'incorrect_items' then
    raise exception 'B: seller detail must carry the report category.';
  end if;
  perform public.set_order_issue_report_status(v_report_id, 'resolved', 'Replacement sent to customer');
  perform pg_temp.sign_out_rem();

  v_tracking := public.get_tracking_order(v_o1_token);
  if (v_tracking -> 'issue_reports' -> 0 ->> 'resolution_note') is distinct from 'Replacement sent to customer' then
    raise exception 'B: customer tracking view must show the seller resolution note.';
  end if;
  if (v_tracking -> 'issue_reports' -> 0 ->> 'status') <> 'resolved' then
    raise exception 'B: customer tracking view must show the resolved status.';
  end if;

  -- Cross-seller detail still denied.
  perform pg_temp.sign_in_rem(v_user_b);
  v_err := null;
  begin
    perform public.get_seller_order_detail(v_o1);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'B/E1: cross-seller order detail must be denied.'; end if;

  -- =========================================================================
  -- D. Formatted + partial WhatsApp search (seller-wide and shop lists)
  -- =========================================================================
  perform pg_temp.sign_in_rem(v_user_a);
  foreach v_variant in array array[
    '0712', '0712 34', '0712-345-678', '712-345', '712345', '+254 712',
    '+254712345678', '254712345678', '(0712) 345 678', '0712345678'
  ]
  loop
    select count(*) into v_count
    from public.list_seller_orders_all(
      p_shop_id => null, p_search => v_variant, p_limit => 100, p_offset => 0
    ) where order_id = v_o1;
    if v_count <> 1 then
      raise exception 'D: search % must find the 0712345678 order.', v_variant;
    end if;
  end loop;

  foreach v_variant in array array['0110', '0110 123', '110123456', '+254 110 123 456']
  loop
    select count(*) into v_count
    from public.list_seller_orders_all(
      p_shop_id => null, p_search => v_variant, p_limit => 100, p_offset => 0
    ) where order_id = v_o2;
    if v_count <> 1 then
      raise exception 'D: search % must find the 0110123456 order.', v_variant;
    end if;
  end loop;

  select count(*) into v_count
  from public.list_seller_orders(
    v_shop_a, null, null, '0712 34', null, null, 100, 0
  ) where order_id = v_o1;
  if v_count <> 1 then raise exception 'D: shop-scoped list must support formatted partials.'; end if;

  select count(*) into v_count
  from public.list_seller_orders_all(
    p_shop_id => null, p_search => '0712 34', p_limit => 100, p_offset => 0
  ) where order_id = v_o2;
  if v_count <> 0 then raise exception 'D: partial search must not overmatch other customers.'; end if;

  -- =========================================================================
  -- G. Public payload hygiene
  -- =========================================================================
  perform pg_temp.sign_out_rem();
  v_tracking := public.get_tracking_order(v_o1_token);
  if v_tracking ? 'shop_id' or v_tracking ? 'order_id' or v_tracking ? 'id' then
    raise exception 'G: tracking payload must not expose internal ids at top level.';
  end if;
  if jsonb_array_length(v_tracking -> 'items') > 0 and (v_tracking -> 'items' -> 0) ? 'id' then
    raise exception 'G: tracking items must not expose internal ids.';
  end if;
  if jsonb_array_length(v_tracking -> 'history') > 0 and (v_tracking -> 'history' -> 0) ? 'id' then
    raise exception 'G: tracking history must not expose internal ids.';
  end if;
  if (v_tracking -> 'issue_reports' -> 0) ? 'id' then
    raise exception 'G: tracking issue reports must not expose internal ids.';
  end if;
  if position('+254712345678' in v_tracking::text) > 0 then
    raise exception 'G: tracking payload must not expose the customer WhatsApp number.';
  end if;

  -- Public product RPCs declare no shop_id output column anymore.
  select count(*) into v_count
  from pg_catalog.pg_proc as p
  join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('list_public_products', 'get_public_product')
    and p.proargnames::text like '%shop_id%';
  if v_count <> 0 then
    raise exception 'G: public product RPCs must not return shop_id.';
  end if;

  -- Public product rows still resolve anonymously with the route identifier.
  select count(*) into v_count
  from public.list_public_products(p_shop_slug => v_slug_a, p_limit => 10, p_offset => 0)
  where product_id = v_p;
  if v_count <> 1 then raise exception 'G/F: published product must remain publicly listable by slug.'; end if;
  select count(*) into v_count
  from public.get_public_product(p_shop_slug => v_slug_a, p_product_id => v_p)
  where product_id = v_p;
  if v_count <> 1 then raise exception 'G/F: direct product lookup by slug+id must succeed.'; end if;
  -- Deleted/wrong-shop product lookup returns nothing.
  select count(*) into v_count
  from public.get_public_product(p_shop_slug => v_slug_b, p_product_id => v_p);
  if v_count <> 0 then raise exception 'F: product must not resolve under a different shop slug.'; end if;

  perform pg_temp.sign_out_rem();
  raise notice 'PHASE89_REMEDIATION_OK';
end;
$rem$;

rollback;
