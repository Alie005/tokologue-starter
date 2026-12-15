-- Phase 7: Orders and checkout tests.
--
-- Run the whole script in one execution from the staging administrative
-- connection. Test data is rolled back at the end. This script contains no
-- schema changes and no COMMIT.
--
-- Requires migrations through 202612140002 (Phase 8 stored order references
-- asserted below; Phase 9 create_order also returns tracking_token, which
-- the selects below capture into v_tracking_token).

begin;

-- WhatsApp normalization
do $$
declare
  v_normalized text;
begin
  select public.normalize_whatsapp_number('0712345678') into v_normalized;
  if v_normalized <> '+254712345678' then raise exception 'Expected +254712345678, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('0112345678') into v_normalized;
  if v_normalized <> '+254112345678' then raise exception 'Expected +254112345678 for 01 number, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('+254712345678') into v_normalized;
  if v_normalized <> '+254712345678' then raise exception 'Expected +254712345678, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('  +254 712 345 678  ') into v_normalized;
  if v_normalized <> '+254712345678' then raise exception 'Expected +254712345678, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('+14155552671') into v_normalized;
  if v_normalized <> '+14155552671' then raise exception 'Expected international number preserved, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('071234567') into v_normalized;
  if v_normalized is not null then raise exception 'Expected null for too-short number, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('invalid') into v_normalized;
  if v_normalized is not null then raise exception 'Expected null for invalid number, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('0795436036') into v_normalized;
  if v_normalized <> '+254795436036' then raise exception 'Expected +254795436036, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('0112889665') into v_normalized;
  if v_normalized <> '+254112889665' then raise exception 'Expected +254112889665, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('254712345678') into v_normalized;
  if v_normalized <> '+254712345678' then raise exception 'Expected +254712345678 for bare 254 number, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('00441512345678') into v_normalized;
  if v_normalized <> '+441512345678' then raise exception 'Expected +441512345678 for 00 number, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('0201234567') into v_normalized;
  if v_normalized is not null then raise exception 'Expected null for non-mobile 0-leading number, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('+1234567') into v_normalized;
  if v_normalized is not null then raise exception 'Expected null for too-short international number, got %', v_normalized; end if;

  select public.normalize_whatsapp_number('712345678') into v_normalized;
  if v_normalized is not null then raise exception 'Expected null for bare subscriber number, got %', v_normalized; end if;
end $$;

do $phase7$
declare
  v_user uuid := gen_random_uuid();
  v_other_user uuid := gen_random_uuid();
  v_account uuid;
  v_other_account uuid;
  v_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_category uuid := gen_random_uuid();
  v_shop_pub uuid := gen_random_uuid();
  v_slug_pub text;
  v_shop_unlisted uuid := gen_random_uuid();
  v_slug_unlisted text;
  v_shop_closed uuid := gen_random_uuid();
  v_slug_closed text;
  v_shop_expired uuid := gen_random_uuid();
  v_slug_expired text;
  v_p_tracked uuid := gen_random_uuid();
  v_p_untracked uuid := gen_random_uuid();
  v_p_variant uuid := gen_random_uuid();
  v_p_prodlevel_zero uuid := gen_random_uuid();
  v_variant_prodlevel uuid := gen_random_uuid();
  v_p_unlisted uuid := gen_random_uuid();
  v_variant_active uuid := gen_random_uuid();
  v_variant_inactive uuid := gen_random_uuid();
  v_order_id uuid;
  v_order_ref text;
  v_tracking_token text;
  v_total_minor bigint;
  v_status text;
  v_customer_name text;
  v_customer_whatsapp text;
  v_fulfillment_method text;
  v_subtotal bigint;
  v_total bigint;
  v_delivery_fee bigint;
  v_count bigint;
  v_qty integer;
  v_events_before bigint;
  v_events_after bigint;
  v_detail text;
  v_items jsonb;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  v_slug_pub := 'phase7-pub-' || v_token;
  v_slug_unlisted := 'phase7-unlisted-' || v_token;
  v_slug_closed := 'phase7-closed-' || v_token;
  v_slug_expired := 'phase7-expired-' || v_token;

  insert into auth.users (id, email, aud, role)
  values
    (v_user, 'p7-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_other_user, 'p7-other-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account from public.seller_accounts where owner_profile_id = v_user;
  select id into v_other_account from public.seller_accounts where owner_profile_id = v_other_user;
  if v_account is null or v_other_account is null then
    raise exception 'Phase 2 did not create isolated seller accounts.';
  end if;

  -- Active trial for the main test account; other account unused for orders.
  update public.seller_accounts
  set trial_started_at = pg_catalog.now()
  where id = v_account;

  insert into public.platform_categories (id, name, slug, sort_order, is_active)
  values (v_category, 'Phase7 Category ' || v_token, 'phase7-category-' || v_token, 0, true);

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods) values
    (v_shop_pub, v_account, 'Phase7 Published ' || v_token, v_slug_pub, 'published', 'Published shop ' || v_token, '{"delivery": true, "collection": true}'::jsonb),
    (v_shop_unlisted, v_account, 'Phase7 Unlisted ' || v_token, v_slug_unlisted, 'unlisted', 'Direct-link shop ' || v_token, '{"delivery": false, "collection": true}'::jsonb),
    (v_shop_closed, v_account, 'Phase7 Closed ' || v_token, v_slug_closed, 'temporarily_closed', 'Closed shop ' || v_token, '{"delivery": false, "collection": true}'::jsonb),
    (v_shop_expired, v_account, 'Phase7 Expired ' || v_token, v_slug_expired, 'published', 'Expired shop ' || v_token, '{"delivery": false, "collection": true}'::jsonb);

  insert into public.products (id, shop_id, title, description, price_minor, platform_category_id, status) values
    (v_p_tracked, v_shop_pub, 'Phase7 Tracked ' || v_token, 'Tracked product', 2000, v_category, 'published'),
    (v_p_untracked, v_shop_pub, 'Phase7 Untracked ' || v_token, 'Untracked product', 3000, v_category, 'published'),
    (v_p_variant, v_shop_pub, 'Phase7 Variant ' || v_token, 'Product with variant', 1000, null, 'published'),
    (v_p_unlisted, v_shop_unlisted, 'Phase7 Unlisted Product ' || v_token, 'Unlisted shop product', 500, null, 'published');

  insert into public.product_variants (id, product_id, name, sku, attributes, price_minor, currency, sort_order, is_active) values
    (v_variant_active, v_p_variant, 'Large', 'SKU-ACTIVE-' || v_token, '{"Size":"Large"}'::jsonb, 1500, 'KES', 0, true),
    (v_variant_inactive, v_p_variant, 'Small', 'SKU-INACTIVE-' || v_token, '{"Size":"Small"}'::jsonb, 1200, 'KES', 1, false);

  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers) values
    (gen_random_uuid(), v_shop_pub, v_p_tracked, null, true, 10, true),
    (gen_random_uuid(), v_shop_pub, v_p_untracked, null, false, null, false),
    (gen_random_uuid(), v_shop_pub, v_p_variant, v_variant_active, true, 5, true),
    (gen_random_uuid(), v_shop_unlisted, v_p_unlisted, null, false, null, false);

  select count(*) into v_events_before from public.inventory_events;

  -- Valid guest order (anon) with Kenyan local number and delivery details.
  set local role anon;
  select * into v_order_id, v_order_ref, v_total_minor, v_status, v_tracking_token
  from public.create_order(
    'phase7-success-' || v_token,
    v_slug_pub,
    'John Doe',
    '0712345678',
    'delivery',
    jsonb_build_object('area', 'Nairobi CBD', 'notes', 'Call on arrival'),
    jsonb_build_array(
      jsonb_build_object('product_id', v_p_tracked, 'quantity', 2, 'expected_unit_price_minor', 2000)
    ),
    false
  );
  reset role;

  if v_status <> 'pending' then raise exception 'Expected pending status, got %', v_status; end if;
  if v_total_minor <> 4000 then raise exception 'Expected total 4000, got %', v_total_minor; end if;
  if v_order_ref !~ '^ORD-[0-9A-F]{16}$' then raise exception 'Unexpected order reference %', v_order_ref; end if;
  select o.order_reference into v_customer_name from public.orders as o where o.id = v_order_id;
  if v_customer_name <> v_order_ref then raise exception 'Stored reference % must equal returned %', v_customer_name, v_order_ref; end if;

  select o.customer_name, o.customer_whatsapp, o.fulfillment_method, o.subtotal_minor, o.delivery_fee_minor, o.total_minor, o.status
  into v_customer_name, v_customer_whatsapp, v_fulfillment_method, v_subtotal, v_delivery_fee, v_total, v_status
  from public.orders as o where o.id = v_order_id;

  if v_customer_name <> 'John Doe' then raise exception 'Expected John Doe, got %', v_customer_name; end if;
  if v_customer_whatsapp <> '+254712345678' then raise exception 'Expected normalized WhatsApp +254712345678, got %', v_customer_whatsapp; end if;
  if v_fulfillment_method <> 'delivery' then raise exception 'Expected delivery, got %', v_fulfillment_method; end if;
  if v_subtotal <> 4000 or v_delivery_fee <> 0 or v_total <> 4000 then
    raise exception 'Expected totals 4000/0/4000, got %/%/%', v_subtotal, v_delivery_fee, v_total;
  end if;
  if v_status <> 'pending' then raise exception 'Expected pending row, got %', v_status; end if;

  select count(*), coalesce(sum(oi.line_total_minor), 0)
  into v_count, v_total_minor
  from public.order_items as oi
  where oi.order_id = v_order_id;
  if v_count <> 1 or v_total_minor <> 4000 then raise exception 'Expected 1 order item totaling 4000, got count=% total=%', v_count, v_total_minor; end if;

  -- Invalid WhatsApp
  begin
    perform public.create_order('phase7-invalid-wa-' || v_token, v_slug_pub, 'Jane', 'invalid', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false);
    raise exception 'Expected invalid WhatsApp rejection';
  exception when others then
    if sqlerrm not like 'Valid WhatsApp number is required%' then raise; end if;
  end;

  -- Empty name
  begin
    perform public.create_order('phase7-empty-name-' || v_token, v_slug_pub, '   ', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false);
    raise exception 'Expected empty name rejection';
  exception when others then
    if sqlerrm not like 'Customer name is required%' then raise; end if;
  end;

  -- Invalid fulfillment
  begin
    perform public.create_order('phase7-bad-fulfill-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'pickup', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false);
    raise exception 'Expected invalid fulfillment rejection';
  exception when others then
    if sqlerrm not like 'Fulfillment method must be delivery or collection%' then raise; end if;
  end;

  -- Delivery details required
  begin
    perform public.create_order('phase7-delivery-details-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'delivery', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false);
    raise exception 'Expected delivery details rejection';
  exception when others then
    if sqlerrm not like 'Delivery details are required for delivery orders%' then raise; end if;
  end;

  -- Shop not found
  begin
    perform public.create_order('phase7-nosuch-shop-' || v_token, 'no-such-shop-' || v_token, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false);
    raise exception 'Expected shop not found rejection';
  exception when others then
    if sqlerrm not like 'Shop not found%' then raise; end if;
  end;

  -- Fulfillment not offered
  begin
    perform public.create_order('phase7-unoffered-delivery-' || v_token, v_slug_unlisted, 'Jane', '+254712345678', 'delivery', jsonb_build_object('area','Nairobi'),
      jsonb_build_array(jsonb_build_object('product_id', v_p_unlisted, 'quantity', 1)), false);
    raise exception 'Expected delivery-not-offered rejection';
  exception when others then
    if sqlerrm not like 'This shop does not offer delivery%' then raise; end if;
  end;

  -- Temporarily closed shop
  begin
    perform public.create_order('phase7-closed-' || v_token, v_slug_closed, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false);
    raise exception 'Expected closed shop rejection';
  exception when others then
    if sqlerrm not like 'Shop is not accepting orders%' then raise; end if;
  end;

  -- Expired shop
  update public.seller_accounts
  set trial_started_at = pg_catalog.now() - interval '40 days',
      trial_ends_at = null,
      trial_shop_id = null
  where id = v_account;
  begin
    perform public.create_order('phase7-expired-' || v_token, v_slug_expired, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)), false);
    raise exception 'Expected expired shop rejection';
  exception when others then
    if sqlerrm not like 'This shop is temporarily unavailable%' then raise; end if;
  end;
  update public.seller_accounts
  set trial_started_at = pg_catalog.now()
  where id = v_account;

  -- Product not found
  begin
    perform public.create_order('phase7-noproduct-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', '00000000-0000-0000-0000-000000000000', 'quantity', 1)), false);
    raise exception 'Expected product not found rejection';
  exception when others then
    if sqlerrm not like 'Product not found%' then raise; end if;
  end;

  -- Cross-shop product
  begin
    perform public.create_order('phase7-cross-shop-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_unlisted, 'quantity', 1)), false);
    raise exception 'Expected cross-shop rejection';
  exception when others then
    if sqlerrm not like 'Product does not belong to this shop%' then raise; end if;
  end;

  -- Variant required when active variants exist
  begin
    perform public.create_order('phase7-variant-required-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_variant, 'quantity', 1)), false);
    raise exception 'Expected variant-required rejection';
  exception when others then
    if sqlerrm not like 'Select an option for this product%' then raise; end if;
  end;

  -- Variant not found
  begin
    perform public.create_order('phase7-variant-missing-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_variant, 'variant_id', '00000000-0000-0000-0000-000000000000', 'quantity', 1)), false);
    raise exception 'Expected variant not found rejection';
  exception when others then
    if sqlerrm not like 'Variant not found%' then raise; end if;
  end;

  -- Variant mismatch
  begin
    perform public.create_order('phase7-variant-mismatch-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'variant_id', v_variant_active, 'quantity', 1)), false);
    raise exception 'Expected variant mismatch rejection';
  exception when others then
    if sqlerrm not like 'Variant does not belong to this product%' then raise; end if;
  end;

  -- Inactive variant
  begin
    perform public.create_order('phase7-inactive-variant-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_variant, 'variant_id', v_variant_inactive, 'quantity', 1)), false);
    raise exception 'Expected inactive variant rejection';
  exception when others then
    if sqlerrm not like 'Variant is not available%' then raise; end if;
  end;

  -- Insufficient stock
  begin
    perform public.create_order('phase7-insufficient-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 999)), false);
    raise exception 'Expected insufficient stock rejection';
  exception when others then
    if sqlerrm not like 'Insufficient stock%' then raise; end if;
    get stacked diagnostics v_detail = PG_EXCEPTION_DETAIL;
    if v_detail is null or v_detail not like '%"product_id": "' || v_p_tracked::text || '"%' then
      raise exception 'Expected stock detail identifying the product, got %', v_detail;
    end if;
    if v_detail not like '%"requested_quantity": 999%' or v_detail not like '%"available_quantity": 10%' then
      raise exception 'Expected stock detail quantities 999/10, got %', v_detail;
    end if;
  end;

  -- Tracked zero stock at product level must reject even when ordering a variant
  -- (product-level inventory row, no variant inventory row).
  insert into public.products (id, shop_id, title, price_minor, status)
  values (v_p_prodlevel_zero, v_shop_pub, 'Phase7 ProductLevelZero ' || v_token, 1000, 'published');
  insert into public.product_variants (id, product_id, name, attributes, price_minor, currency, sort_order, is_active)
  values (v_variant_prodlevel, v_p_prodlevel_zero, 'Large', '{"Size":"Large"}'::jsonb, 1000, 'KES', 0, true);
  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers)
  values (gen_random_uuid(), v_shop_pub, v_p_prodlevel_zero, null, true, 0, true);
  begin
    perform public.create_order('phase7-prodlevel-zero-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_prodlevel_zero, 'variant_id', v_variant_prodlevel, 'quantity', 1)), false);
    raise exception 'Expected product-level zero stock rejection for variant order';
  exception when others then
    if sqlerrm not like 'Insufficient stock%' then raise; end if;
  end;

  -- Price mismatch requires acknowledgement
  begin
    perform public.create_order('phase7-price-mismatch-' || v_token, v_slug_pub, 'Jane', '+254712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1, 'expected_unit_price_minor', 1900)), false);
    raise exception 'Expected PRICE_CHANGED';
  exception when others then
    if sqlerrm not like 'PRICE_CHANGED%' then raise; end if;
  end;

  -- Price mismatch accepted with explicit acknowledgement
  select * into v_order_id, v_order_ref, v_total_minor, v_status, v_tracking_token
  from public.create_order(
    'phase7-price-ack-' || v_token,
    v_slug_pub,
    'Jane',
    '+254712345678',
    'collection',
    null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1, 'expected_unit_price_minor', 1900)),
    true
  );
  if v_total_minor <> 2000 then raise exception 'Acknowledged order must use authoritative price 2000, got %', v_total_minor; end if;

  -- Variant price override
  select * into v_order_id, v_order_ref, v_total_minor, v_status, v_tracking_token
  from public.create_order(
    'phase7-variant-price-' || v_token,
    v_slug_pub,
    'Jane',
    '+254712345678',
    'collection',
    null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_variant, 'variant_id', v_variant_active, 'quantity', 2, 'expected_unit_price_minor', 1500)),
    false
  );
  if v_total_minor <> 3000 then raise exception 'Expected variant total 3000, got %', v_total_minor; end if;

  -- Untracked product allowed
  select * into v_order_id, v_order_ref, v_total_minor, v_status, v_tracking_token
  from public.create_order(
    'phase7-untracked-' || v_token,
    v_slug_pub,
    'Jane',
    '+254712345678',
    'collection',
    null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_untracked, 'quantity', 100)),
    false
  );
  if v_total_minor <> 300000 then raise exception 'Expected untracked total 300000, got %', v_total_minor; end if;

  -- Unlisted direct-link shop can accept orders when configured (not closed/expired)
  select * into v_order_id, v_order_ref, v_total_minor, v_status, v_tracking_token
  from public.create_order(
    'phase7-unlisted-ok-' || v_token,
    v_slug_unlisted,
    'Jane',
    '+254712345678',
    'collection',
    null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_unlisted, 'quantity', 1)),
    false
  );
  if v_status <> 'pending' or v_total_minor <> 500 then raise exception 'Expected unlisted direct-link order pending/500, got %/%', v_status, v_total_minor; end if;

  -- Idempotency: same key returns same order, no duplicate row
  select * into v_order_id, v_order_ref, v_total_minor, v_status, v_tracking_token
  from public.create_order(
    'phase7-idem-' || v_token,
    v_slug_pub,
    'Idem',
    '+254712345678',
    'collection',
    null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 1)),
    false
  );
  perform 1 from public.create_order(
    'phase7-idem-' || v_token,
    v_slug_pub,
    'Different Name',
    '+254700000000',
    'collection',
    null,
    jsonb_build_array(jsonb_build_object('product_id', v_p_tracked, 'quantity', 5)),
    false
  );
  select count(*) into v_count from public.orders as o where o.idempotency_key = 'phase7-idem-' || v_token;
  if v_count <> 1 then raise exception 'Expected 1 idempotent order, got %', v_count; end if;
  select o.customer_name, o.total_minor into v_customer_name, v_total_minor
  from public.orders as o where o.idempotency_key = 'phase7-idem-' || v_token;
  if v_customer_name <> 'Idem' or v_total_minor <> 2000 then raise exception 'Idempotent retry changed order data: % / %', v_customer_name, v_total_minor; end if;

  -- Inventory unchanged after submissions; no new inventory events.
  select ii.quantity_on_hand into v_qty
  from public.inventory_items as ii
  where ii.product_id = v_p_tracked and ii.variant_id is null and ii.is_tracked = true;
  if v_qty <> 10 then raise exception 'Tracked inventory must remain unchanged after order submission, got %', v_qty; end if;

  select count(*) into v_events_after from public.inventory_events;
  if v_events_after <> v_events_before then
    raise exception 'Order submission must not insert inventory events (before %, after %)', v_events_before, v_events_after;
  end if;

  -- get_order_by_reference is member-only (no public PII leak).
  set local role anon;
  begin
    perform * from public.get_order_by_reference(v_order_ref);
    raise exception 'Anon should not execute get_order_by_reference';
  exception when others then
    if sqlerrm not like '%permission denied%' then raise; end if;
  end;
  reset role;

  -- Authenticated non-member cannot read another shop's order.
  perform set_config('request.jwt.claim.sub', v_other_user::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other_user::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count
  from public.get_order_by_reference(v_order_ref);
  if v_count <> 0 then raise exception 'Non-member must not see order reference, got % rows', v_count; end if;
  reset role;

  -- Shop member can read.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_user::text, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_count
  from public.get_order_by_reference(v_order_ref);
  if v_count <> 1 then raise exception 'Member should see order reference, got % rows', v_count; end if;
  reset role;

  raise notice 'Phase 7 order and checkout tests passed.';
end;
$phase7$;

rollback;
