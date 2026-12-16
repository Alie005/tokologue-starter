-- Phase 10: subscriptions, M-Pesa payment attempts/events, lifecycle,
-- eligibility gates, sales ledger/exports, snapshots/purge, retention,
-- notifications and exceptional admin corrections.
--
-- Run in one execution from the staging administrative connection.
-- Requires migrations through 202612150002_phase10_gates_and_public.sql.
-- All test data is rolled back.

begin;

create or replace function pg_temp.make_order_p10(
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

create or replace function pg_temp.sign_in_p10(p_user uuid)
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

create or replace function pg_temp.sign_in_mod_p10(p_user uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object(
      'sub', p_user::text,
      'role', 'authenticated',
      'app_metadata', jsonb_build_object('platform_role', 'platform_moderator')
    )::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  set local role authenticated;
end;
$$;

create or replace function pg_temp.sign_out_p10()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  reset role;
end;
$$;

create or replace function pg_temp.admin_p10()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  reset role;
end;
$$;

do $p10$
declare
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_user_mod uuid := gen_random_uuid();
  v_account_a uuid;
  v_account_b uuid;
  v_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_category uuid := gen_random_uuid();
  v_s1 uuid := gen_random_uuid();
  v_s2 uuid := gen_random_uuid();
  v_s3 uuid := gen_random_uuid();
  v_s4 uuid := gen_random_uuid();
  v_s5 uuid := gen_random_uuid();
  v_s6 uuid := gen_random_uuid();
  v_s7 uuid := gen_random_uuid();
  v_s8 uuid := gen_random_uuid();
  v_b1 uuid := gen_random_uuid();
  v_b2 uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();
  v_p3 uuid := gen_random_uuid();
  v_slug1 text;
  v_slug3 text;
  v_err text;
  v_attempt uuid;
  v_attempt2 uuid;
  v_amount bigint;
  v_bundle uuid;
  v_result jsonb;
  v_covered boolean;
  v_count bigint;
  v_csv text;
  v_order1 uuid; v_order1_ref text; v_dummy bigint; v_track_dummy text; v_status2 text;
  v_trial_shop uuid;
  v_trial_end timestamptz; v_trial_start timestamptz;
  v_job uuid;
  v_lifecycle jsonb;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  v_slug1 := 'p10-s1-' || v_token;
  v_slug3 := 'p10-s3-' || v_token;

  insert into auth.users (id, email, aud, role)
  values
    (v_user_a, 'p10-a-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_b, 'p10-b-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_mod, 'p10-mod-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account_a from public.seller_accounts where owner_profile_id = v_user_a;
  select id into v_account_b from public.seller_accounts where owner_profile_id = v_user_b;

  insert into public.platform_categories (id, name, slug, sort_order, is_active)
  values (v_category, 'P10 Category ' || v_token, 'p10-category-' || v_token, 0, true);

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods) values
    (v_s1, v_account_a, 'P10 Shop One ' || v_token, v_slug1, 'published', 'S1', '{"delivery": true, "collection": true}'::jsonb),
    (v_s2, v_account_a, 'P10 Bundle A ' || v_token, 'p10-s2-' || v_token, 'published', 'S2', '{"delivery": true, "collection": true}'::jsonb),
    (v_s3, v_account_a, 'P10 Bundle B ' || v_token, v_slug3, 'published', 'S3', '{"delivery": true, "collection": true}'::jsonb),
    (v_s4, v_account_a, 'P10 Bundle C ' || v_token, 'p10-s4-' || v_token, 'published', 'S4', '{"delivery": true, "collection": true}'::jsonb),
    (v_s5, v_account_a, 'P10 Bundle D ' || v_token, 'p10-s5-' || v_token, 'published', 'S5', '{"delivery": true, "collection": true}'::jsonb),
    (v_s6, v_account_a, 'P10 Bundle E ' || v_token, 'p10-s6-' || v_token, 'published', 'S6', '{"delivery": true, "collection": true}'::jsonb),
    (v_s7, v_account_a, 'P10 Upgrade ' || v_token, 'p10-s7-' || v_token, 'published', 'S7', '{"delivery": true, "collection": true}'::jsonb),
    (v_s8, v_account_a, 'P10 Spare ' || v_token, 'p10-s8-' || v_token, 'published', 'S8', '{"delivery": true, "collection": true}'::jsonb);

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods) values
    (v_b1, v_account_b, 'P10 Trial Shop ' || v_token, 'p10-b1-' || v_token, 'draft', 'B1', '{"delivery": true, "collection": true}'::jsonb),
    (v_b2, v_account_b, 'P10 Second Shop ' || v_token, 'p10-b2-' || v_token, 'draft', 'B2', '{"delivery": true, "collection": true}'::jsonb);

  insert into public.products (id, shop_id, title, description, price_minor, platform_category_id, status) values
    (v_p1, v_s1, 'P10 Widget One ' || v_token, 'Widget', 2000, v_category, 'published'),
    (v_p3, v_s3, 'P10 Widget Three ' || v_token, 'Widget', 3000, v_category, 'published');

  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers) values
    (gen_random_uuid(), v_s1, v_p1, null, true, 20, true),
    (gen_random_uuid(), v_s3, v_p3, null, true, 20, true);

  -- Account A: grandfathered legacy trial already expired (31 days ago).
  update public.seller_accounts
  set trial_started_at = pg_catalog.now() - interval '31 days',
      trial_ends_at = null,
      trial_shop_id = null
  where id = v_account_a;

  -- =========================================================================
  -- 1. Quoting (server-side pricing)
  -- =========================================================================
  perform pg_temp.sign_in_p10(v_user_a);

  select total_minor into v_amount
  from public.quote_subscription(array[v_s1], 1, null);
  if v_amount <> 25000 then raise exception 'Quote: individual 1mo must be 25000, got %.', v_amount; end if;

  select total_minor, discount_minor into v_amount, v_count
  from public.quote_subscription(array[v_s2, v_s3, v_s4, v_s5, v_s6], 6, 5);
  if v_amount <> 637500 or v_count <> 112500 then
    raise exception 'Quote: bundle 5x6mo must total 637500 (discount 112500), got %/%.', v_amount, v_count;
  end if;

  v_err := null;
  begin
    perform public.quote_subscription(array[v_s1, v_s2], 1, null);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Quote: 2 shops without capacity must be rejected.'; end if;

  -- =========================================================================
  -- 2. Individual purchase attempt + verified application (idempotent)
  -- =========================================================================
  select attempt_id, amount_minor into v_attempt, v_amount
  from public.create_subscription_payment('purchase', array[v_s1], 1, '0712345678', null, null);
  if v_amount <> 25000 then raise exception 'Attempt: amount must be 25000, got %.', v_amount; end if;

  select pg_catalog.count(*) into v_count from public.shop_subscriptions where shop_id = v_s1;
  if v_count <> 0 then raise exception 'Attempt: creating an attempt must not grant coverage.'; end if;

  if public.shop_is_covered(v_s1) then raise exception 'Gate: legacy-expired shop must not be covered.'; end if;

  -- Sellers cannot apply payments themselves.
  v_err := null;
  begin
    perform public.apply_verified_payment(v_attempt, 'P10EARLY1', 25000, '254712345678');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Apply: authenticated seller must not apply payments.'; end if;

  perform pg_temp.sign_out_p10();

  -- Orders are refused for an uncovered shop.
  v_err := null;
  begin
    perform pg_temp.make_order_p10(
      'p10-blocked-' || v_token, v_slug1, 'Jane Muthoni', '0712345678', 'collection', null,
      jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1)), false);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Gate: create_order must fail for an uncovered shop.'; end if;
  if v_err not like '%subscription%' and v_err not like '%expired%' and v_err not like '%unavailable%' then
    raise exception 'Gate: unexpected create_order error: %', v_err;
  end if;

  -- Wrong amount is refused; correct amount applies exactly once.
  v_err := null;
  begin
    perform public.apply_verified_payment(v_attempt, 'P10RCPT1', 9999, '254712345678');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Apply: amount mismatch must be refused.'; end if;

  v_result := public.apply_verified_payment(v_attempt, 'P10RCPT1', 25000, '254712345678');
  if not (v_result ->> 'applied')::boolean then raise exception 'Apply: first verified payment must apply.'; end if;

  v_result := public.apply_verified_payment(v_attempt, 'P10RCPT1', 25000, '254712345678');
  if not (v_result ->> 'duplicate')::boolean then raise exception 'Apply: replay with same receipt must be a duplicate no-op.'; end if;

  v_err := null;
  begin
    perform public.apply_verified_payment(v_attempt, 'P10OTHER1', 25000, '254712345678');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Apply: replay with a different receipt must be refused.'; end if;

  select pg_catalog.count(*) into v_count from public.shop_subscriptions where shop_id = v_s1 and status = 'active';
  if v_count <> 1 then raise exception 'Apply: exactly one active subscription must exist for S1.'; end if;

  if not public.shop_is_covered(v_s1) then raise exception 'Apply: S1 must be covered after payment.'; end if;
  if public.shop_coverage_state(v_s1) <> 'active' then raise exception 'Apply: S1 state must be active.'; end if;

  -- Provider-event log is idempotent.
  v_result := public.record_payment_provider_event(
    'co-p10-1:0:P10RCPT1', 'co-p10-1', '0', 'P10RCPT1', 25000, '254712345678', '{}'::jsonb, 'received', null);
  if (v_result ->> 'duplicate')::boolean then raise exception 'Events: first event must insert.'; end if;
  v_result := public.record_payment_provider_event(
    'co-p10-1:0:P10RCPT1', 'co-p10-1', '0', 'P10RCPT1', 25000, '254712345678', '{}'::jsonb, 'received', null);
  if not (v_result ->> 'duplicate')::boolean then raise exception 'Events: replayed event must be a duplicate.'; end if;

  -- A covered shop accepts orders again.
  select * into v_order1, v_order1_ref, v_dummy, v_status2, v_track_dummy
  from pg_temp.make_order_p10(
    'p10-o1-' || v_token, v_slug1, 'Jane Muthoni', '0712345678', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1)), false);
  if v_order1 is null then raise exception 'Gate: covered shop must accept orders.'; end if;

  -- =========================================================================
  -- 3. Bundle purchase, upgrade, downgrade, renewal
  -- =========================================================================
  perform pg_temp.sign_in_p10(v_user_a);
  select attempt_id, amount_minor into v_attempt, v_amount
  from public.create_subscription_payment(
    'purchase', array[v_s2, v_s3, v_s4, v_s5, v_s6], 6, '0712345678', null, 5);
  if v_amount <> 637500 then raise exception 'Bundle attempt amount must be 637500, got %.', v_amount; end if;
  perform pg_temp.sign_out_p10();

  perform public.record_stk_push_initiated(v_attempt, 'co-bundle-1', 'mo-bundle-1');
  v_result := public.apply_verified_payment(v_attempt, 'P10BUNDLE1', 637500, '254712345678');
  if not (v_result ->> 'applied')::boolean then raise exception 'Bundle apply must succeed.'; end if;

  select bundle_id into v_bundle from public.shop_subscriptions where shop_id = v_s2;
  if v_bundle is null then raise exception 'Bundle: S2 must reference a bundle.'; end if;
  select pg_catalog.count(*) into v_count from public.bundle_shops where bundle_id = v_bundle;
  if v_count <> 5 then raise exception 'Bundle: expected 5 bundle shops, got %.', v_count; end if;
  if not public.shop_is_covered(v_s3) then raise exception 'Bundle: S3 must be covered.'; end if;

  perform pg_temp.sign_in_p10(v_user_a);
  select attempt_id, amount_minor into v_attempt2, v_amount
  from public.create_subscription_payment('upgrade', array[v_s7], 1, '0712345678', v_bundle, null);
  -- Upgrade to Tier 10 charges the new shop plus the 4 newly created unused
  -- slots at KES 250/month for the remaining period:
  -- (1 + 4) x 25000 x 6 months x 0.85 = 637500 maximum, prorated.
  if v_amount <= 0 or v_amount > 637500 then
    raise exception 'Upgrade amount must be prorated within (0,637500], got %.', v_amount;
  end if;
  perform pg_temp.sign_out_p10();

  v_result := public.apply_verified_payment(v_attempt2, 'P10UPGRADE1', v_amount, '254712345678');
  if not (v_result ->> 'applied')::boolean then raise exception 'Upgrade apply must succeed.'; end if;
  select capacity into v_count from public.subscription_bundles where id = v_bundle;
  if v_count <> 10 then raise exception 'Upgrade: capacity must become 10, got %.', v_count; end if;
  select pg_catalog.count(*) into v_count from public.bundle_shops where bundle_id = v_bundle;
  if v_count <> 6 then raise exception 'Upgrade: expected 6 bundle shops, got %.', v_count; end if;

  perform pg_temp.sign_in_p10(v_user_a);
  perform public.schedule_bundle_downgrade(v_bundle, 5);
  perform public.remove_shop_from_bundle(v_s7);
  perform pg_temp.sign_out_p10();

  if public.shop_is_covered(v_s7) then raise exception 'Downgrade prep: removed shop must lose coverage.'; end if;

  update public.subscription_bundles
  set period_start = pg_catalog.now() - interval '7 days',
      period_end = pg_catalog.now() - interval '1 day', grace_end = pg_catalog.now() + interval '2 days'
  where id = v_bundle;
  update public.shop_subscriptions
  set coverage_start = pg_catalog.now() - interval '7 days',
      coverage_end = pg_catalog.now() - interval '1 day', grace_end = pg_catalog.now() + interval '2 days'
  where bundle_id = v_bundle;

  v_lifecycle := public.run_subscription_lifecycle();
  select b.capacity into v_dummy from public.subscription_bundles as b where b.id = v_bundle;
  if v_dummy <> 5 then raise exception 'Downgrade: capacity must be 5 after period end, got %.', v_dummy; end if;
  select pg_catalog.count(*) into v_count from public.subscription_bundles
  where id = v_bundle and scheduled_capacity is not null;
  if v_count <> 0 then raise exception 'Downgrade: scheduled_capacity must be cleared.'; end if;
  if not public.shop_is_covered(v_s2) then raise exception 'Grace: bundle shops stay covered during grace.'; end if;

  -- Renewal applies the downgraded capacity for the next period.
  perform pg_temp.sign_in_p10(v_user_a);
  select attempt_id, amount_minor into v_attempt, v_amount
  from public.create_subscription_payment(
    'renewal', array[v_s2, v_s3, v_s4, v_s5, v_s6], 1, '0712345678', v_bundle, null);
  if v_amount <> 125000 then raise exception 'Renewal amount must be 125000, got %.', v_amount; end if;
  perform pg_temp.sign_out_p10();

  v_result := public.apply_verified_payment(v_attempt, 'P10RENEW1', 125000, '254712345678');
  if not (v_result ->> 'applied')::boolean then raise exception 'Renewal apply must succeed.'; end if;
  select status into v_status2 from public.subscription_bundles where id = v_bundle;
  if v_status2 <> 'active' then raise exception 'Renewal: bundle must be active, got %.', v_status2; end if;

  -- =========================================================================
  -- 4. Grace -> expired lifecycle, then exceptional admin restore
  -- =========================================================================
  update public.shop_subscriptions
  set coverage_start = pg_catalog.now() - interval '7 days',
      coverage_end = pg_catalog.now() - interval '1 hour',
      grace_end = pg_catalog.now() + interval '2 days',
      status = 'active'
  where shop_id = v_s1;

  v_lifecycle := public.run_subscription_lifecycle();
  select status into v_status2 from public.shop_subscriptions where shop_id = v_s1;
  if v_status2 <> 'grace' then raise exception 'Lifecycle: S1 must be grace, got %.', v_status2; end if;
  if not public.shop_is_covered(v_s1) then raise exception 'Lifecycle: grace must remain covered.'; end if;

  update public.shop_subscriptions
  set grace_end = pg_catalog.now() - interval '1 hour'
  where shop_id = v_s1;

  v_lifecycle := public.run_subscription_lifecycle();
  select status into v_status2 from public.shop_subscriptions where shop_id = v_s1;
  if v_status2 <> 'expired' then raise exception 'Lifecycle: S1 must be expired, got %.', v_status2; end if;
  if public.shop_is_covered(v_s1) then raise exception 'Lifecycle: expired shop must not be covered.'; end if;

  -- Expiry never deletes the shop.
  select pg_catalog.count(*) into v_count from public.shops where id = v_s1;
  if v_count <> 1 then raise exception 'Lifecycle: expiry must not delete the shop.'; end if;

  perform pg_temp.sign_in_mod_p10(v_user_mod);
  v_err := null;
  begin
    perform public.admin_subscription_correction(v_account_a, v_s1, 'restore_coverage', '  ');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Admin: a reason is required.'; end if;

  perform public.admin_subscription_correction(
    v_account_a, v_s1, 'restore_coverage', 'Support verified a payment issue.', 30);
  perform pg_temp.admin_p10();

  if not public.shop_is_covered(v_s1) then raise exception 'Admin: restored shop must be covered.'; end if;
  select pg_catalog.count(*) into v_count from public.exceptional_admin_actions
  where seller_account_id = v_account_a and shop_id = v_s1;
  if v_count <> 1 then raise exception 'Admin: exceptional action must be recorded exactly once.'; end if;

  -- Audit log is append-only even for the owner connection.
  v_err := null;
  begin
    update public.subscription_audit_events set action = 'tampered' where seller_account_id = v_account_a;
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Audit: updates must be refused.'; end if;

  -- =========================================================================
  -- 5. Extended retention purchase + notifications
  -- =========================================================================
  perform pg_temp.sign_in_p10(v_user_a);
  -- Phase 10 refinement repricing: 6 months retention = (6-1) x KES 50 = KES 250.
  select attempt_id, amount_minor into v_attempt, v_amount
  from public.create_subscription_payment('retention_purchase', array[v_s1], 6, '0712345678', null, null);
  if v_amount <> 25000 then raise exception 'Retention amount must be 25000, got %.', v_amount; end if;
  perform pg_temp.sign_out_p10();

  v_result := public.apply_verified_payment(v_attempt, 'P10RETENT1', 25000, '254712345678');
  if not (v_result ->> 'applied')::boolean then raise exception 'Retention apply must succeed.'; end if;

  select pg_catalog.count(*) into v_count from public.retention_entitlements
  where shop_id = v_s1 and status = 'active';
  if v_count <> 1 then raise exception 'Retention: entitlement must be active for S1.'; end if;

  perform pg_temp.sign_in_p10(v_user_a);
  perform public.set_retention_cancel_at_period_end(v_s1, true);
  perform pg_temp.sign_out_p10();

  select pg_catalog.count(*) into v_count from public.seller_notifications
  where seller_account_id = v_account_a and kind = 'payment_succeeded';
  if v_count < 3 then raise exception 'Notifications: payment notifications must exist, got %.', v_count; end if;

  perform pg_temp.sign_in_p10(v_user_a);
  select id into v_job from public.seller_notifications
  where seller_account_id = v_account_a and kind = 'payment_succeeded' limit 1;
  perform public.mark_notification_read(v_job);
  perform pg_temp.sign_out_p10();

  select pg_catalog.count(*) into v_count from public.seller_notifications
  where id = v_job and is_read;
  if v_count <> 1 then raise exception 'Notifications: mark-read must persist.'; end if;

  -- =========================================================================
  -- 6. Sales ledger, summary, CSV export + cross-account refusal
  -- =========================================================================
  perform pg_temp.sign_in_p10(v_user_a);

  select pg_catalog.count(*) into v_count
  from public.get_sales_summary(v_account_a, null, null) as s
  where s.shop_id = v_s1 and s.order_count >= 1;
  if v_count <> 1 then raise exception 'Sales: summary must include the S1 order.'; end if;

  select pg_catalog.count(*) into v_count
  from public.list_sales_ledger(v_account_a, v_s1, null, null, null, 50, 0) as l
  where l.order_reference = v_order1_ref;
  if v_count <> 1 then raise exception 'Sales: ledger must include order %.', v_order1_ref; end if;

  v_csv := public.export_sales_ledger_csv(v_account_a, v_s1, null, null, null);
  if v_csv not like '%order_reference,submitted_at,shop_name%' or v_csv not like '%' || v_order1_ref || '%' then
    raise exception 'Sales: CSV export must contain the order reference.'
      using detail = pg_catalog.left(v_csv, 300);
  end if;
  perform pg_temp.sign_out_p10();

  perform pg_temp.sign_in_p10(v_user_b);
  v_err := null;
  begin
    perform public.get_sales_summary(v_account_a, null, null);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Sales: another seller must not read the ledger.'; end if;
  perform pg_temp.sign_out_p10();

  -- =========================================================================
  -- 7. Snapshot purge: only after artifact + delivery attempts, never while
  --    an order is in flight; aggregates survive the purge.
  -- =========================================================================
  select * into v_order1, v_order1_ref, v_dummy, v_status2, v_track_dummy
  from pg_temp.make_order_p10(
    'p10-purge1-' || v_token, v_slug3, 'Jane Muthoni', '0712345678', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p3, 'quantity', 1)), false);
  perform pg_temp.make_order_p10(
    'p10-purge2-' || v_token, v_slug3, 'Peter Otieno', '0110123456', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p3, 'quantity', 1)), false);

  update public.orders
  set submitted_at = pg_catalog.now() - interval '40 days',
      status = case when id = v_order1 then 'completed' else 'pending' end
  where shop_id = v_s3;

  v_job := gen_random_uuid();
  insert into public.snapshot_jobs (
    id, seller_account_id, shop_id, frequency, period_start, period_end,
    status, artifact_storage_path, artifact_bytes, delivery_attempts
  ) values (
    v_job, v_account_a, v_s3, 'manual',
    pg_catalog.date_trunc('day', pg_catalog.now() - interval '41 days'),
    pg_catalog.date_trunc('day', pg_catalog.now() - interval '39 days'),
    'generated', 'phase10-test.csv', 500, 2
  );

  perform public.refresh_monthly_sales_aggregates(
    (pg_catalog.date_trunc('month', pg_catalog.now() - interval '40 days'))::date);

  v_result := public.purge_eligible_records();
  select pg_catalog.count(*) into v_count from public.snapshot_jobs where id = v_job and status = 'purged';
  if v_count <> 0 then raise exception 'Purge: job with an in-flight order must not purge.'; end if;

  update public.orders set status = 'cancelled' where shop_id = v_s3 and status = 'pending';

  v_result := public.purge_eligible_records();
  select pg_catalog.count(*) into v_count from public.orders where shop_id = v_s3;
  if v_count <> 0 then raise exception 'Purge: detailed orders must be deleted after snapshot, got %.', v_count; end if;
  select pg_catalog.count(*) into v_count from public.snapshot_jobs where id = v_job and status = 'purged';
  if v_count <> 1 then raise exception 'Purge: job must be marked purged.'; end if;
  select pg_catalog.count(*) into v_count from public.monthly_sales_aggregates
  where shop_id = v_s3
    and period_month = (pg_catalog.date_trunc('month', pg_catalog.now() - interval '40 days'))::date;
  if v_count < 1 then raise exception 'Purge: aggregates must survive the purge.'; end if;

  -- =========================================================================
  -- 8. New-seller trial: first publication starts a 28-day trial covering
  --    only that shop; publishing a second shop is gated.
  -- =========================================================================
  perform pg_temp.sign_in_p10(v_user_b);

  update public.shops set status = 'published' where id = v_b1;
  perform pg_temp.sign_out_p10();

  select trial_shop_id, trial_started_at, trial_ends_at
    into v_trial_shop, v_trial_start, v_trial_end
  from public.seller_accounts where id = v_account_b;

  if v_trial_shop <> v_b1 then raise exception 'Trial: trial shop must be the first published shop.'; end if;
  if v_trial_end - v_trial_start < interval '27 days' or v_trial_end - v_trial_start > interval '29 days' then
    raise exception 'Trial: new trial must last 28 days (got %).', v_trial_end - v_trial_start;
  end if;
  if not public.shop_is_covered(v_b1) then raise exception 'Trial: first shop must be covered.'; end if;
  if public.shop_is_covered(v_b2) then raise exception 'Trial: second shop must not share the new trial.'; end if;

  perform pg_temp.sign_in_p10(v_user_b);
  select status into v_status2 from public.get_seller_account_trial_status(v_account_b);
  if v_status2 <> 'active' then raise exception 'Trial: status must be active, got %.', v_status2; end if;

  v_err := null;
  begin
    update public.shops set status = 'published' where id = v_b2;
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Gate: publishing an uncovered second shop must fail.'; end if;
  if v_err not like '%subscription%' and v_err not like '%Billing%' then
    raise exception 'Gate: unexpected publication error: %', v_err;
  end if;
  perform pg_temp.sign_out_p10();

  -- Due snapshot jobs are created for uncovered-by-retention shops.
  v_count := public.create_due_snapshot_jobs();
  select pg_catalog.count(*) into v_count from public.snapshot_jobs
  where shop_id = v_s8 and frequency = 'monthly';
  if v_count < 1 then raise exception 'Snapshots: a monthly job must be due for S8.'; end if;

  v_lifecycle := public.run_subscription_lifecycle();
  if v_lifecycle is null then raise exception 'Lifecycle: must return a summary.'; end if;

  raise notice 'PHASE10_OK';
end;
$p10$;

rollback;
