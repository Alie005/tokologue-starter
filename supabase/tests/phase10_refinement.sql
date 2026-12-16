-- Phase 10 refinement: retention repricing ((months-1) x KES 50), combined
-- subscription+retention purchase, artifact-based purge eligibility, and
-- seller-wide notifications with trigger-driven resolution.
--
-- Run in one execution from the staging administrative connection.
-- Requires migrations through 202612160001_phase10_refinement.sql.
-- All test data is rolled back.

begin;

create or replace function pg_temp.make_order_p10r(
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

create or replace function pg_temp.sign_in_p10r(p_user uuid)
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

create or replace function pg_temp.sign_out_p10r()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  reset role;
end;
$$;

create or replace function pg_temp.feed_resolved_p10r(p_account uuid, p_notif uuid, p_user uuid)
returns boolean
language plpgsql
as $$
declare
  v_resolved boolean;
begin
  perform pg_temp.sign_in_p10r(p_user);
  select is_resolved into v_resolved
  from public.get_seller_notification_feed(p_account, 50) where id = p_notif;
  perform pg_temp.sign_out_p10r();
  return v_resolved;
end;
$$;

do $p10r$
declare
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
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
  v_b1 uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();
  v_slug1 text;
  v_err text;
  v_attempt uuid;
  v_amount bigint;
  v_total bigint;
  v_ret bigint;
  v_count bigint;
  v_months integer;
  v_result jsonb;
  v_order uuid;
  v_order_ref text;
  v_dummy bigint;
  v_status2 text;
  v_track_dummy text;
  v_notif uuid;
  v_resolved boolean;
  v_job uuid;
  v_issue uuid;
  v_due timestamptz;
  v_pay_status text;
  v_dur integer;
  v_due_amount bigint;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  v_slug1 := 'p10r-s1-' || v_token;

  insert into auth.users (id, email, aud, role)
  values
    (v_user_a, 'p10r-a-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_b, 'p10r-b-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account_a from public.seller_accounts where owner_profile_id = v_user_a;
  select id into v_account_b from public.seller_accounts where owner_profile_id = v_user_b;

  insert into public.platform_categories (id, name, slug, sort_order, is_active)
  values (v_category, 'P10R Category ' || v_token, 'p10r-category-' || v_token, 0, true);

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods) values
    (v_s1, v_account_a, 'P10R Shop One ' || v_token, v_slug1, 'published', 'S1', '{"delivery": true, "collection": true}'::jsonb),
    (v_s2, v_account_a, 'P10R Shop Two ' || v_token, 'p10r-s2-' || v_token, 'published', 'S2', '{"delivery": true, "collection": true}'::jsonb),
    (v_s3, v_account_a, 'P10R Shop Three ' || v_token, 'p10r-s3-' || v_token, 'published', 'S3', '{"delivery": true, "collection": true}'::jsonb),
    (v_s4, v_account_a, 'P10R Shop Four ' || v_token, 'p10r-s4-' || v_token, 'published', 'S4', '{"delivery": true, "collection": true}'::jsonb),
    (v_s5, v_account_a, 'P10R Shop Five ' || v_token, 'p10r-s5-' || v_token, 'published', 'S5', '{"delivery": true, "collection": true}'::jsonb),
    (v_s6, v_account_a, 'P10R Shop Six ' || v_token, 'p10r-s6-' || v_token, 'published', 'S6', '{"delivery": true, "collection": true}'::jsonb);

  insert into public.shops (id, seller_account_id, name, slug, status, description, fulfillment_methods) values
    (v_b1, v_account_b, 'P10R Other Shop ' || v_token, 'p10r-b1-' || v_token, 'draft', 'B1', '{"delivery": true, "collection": true}'::jsonb);

  insert into public.products (id, shop_id, title, description, price_minor, platform_category_id, status)
  values (v_p1, v_s1, 'P10R Widget ' || v_token, 'Widget', 2000, v_category, 'published');

  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers)
  values (gen_random_uuid(), v_s1, v_p1, null, true, 20, true);

  update public.seller_accounts
  set trial_started_at = pg_catalog.now() - interval '31 days',
      trial_ends_at = null,
      trial_shop_id = null
  where id = v_account_a;

  -- =========================================================================
  -- 1. Retention charge formula: (months - 1) x KES 50
  -- =========================================================================
  if public.retention_months_charge_minor(1) <> 0 then raise exception 'Charge: 1 month must be free.'; end if;
  if public.retention_months_charge_minor(2) <> 5000 then raise exception 'Charge: 2 months must be 5000.'; end if;
  if public.retention_months_charge_minor(3) <> 10000 then raise exception 'Charge: 3 months must be 10000.'; end if;
  if public.retention_months_charge_minor(6) <> 25000 then raise exception 'Charge: 6 months must be 25000.'; end if;
  if public.retention_months_charge_minor(0) is not null then raise exception 'Charge: 0 months must be invalid.'; end if;
  if public.retention_months_charge_minor(13) is not null then raise exception 'Charge: 13 months must be invalid.'; end if;

  -- =========================================================================
  -- 2. Combined quote incl. per-shop retention; cross-account refusal
  -- =========================================================================
  perform pg_temp.sign_in_p10r(v_user_a);

  select base_minor, discount_minor, retention_minor, total_minor
    into v_amount, v_dummy, v_ret, v_total
  from public.quote_purchase(array[v_s1], 12, null,
    jsonb_build_array(
      jsonb_build_object('shop_id', v_s1, 'months', 1),
      jsonb_build_object('shop_id', v_s2, 'months', 6)));
  -- base 25000*12=300000, discount 25% = 75000, retention (0 + 25000)
  if v_amount <> 300000 or v_dummy <> 75000 or v_ret <> 25000 or v_total <> 250000 then
    raise exception 'QuotePurchase: expected 300000/75000/25000/250000, got %/%/%/%.',
      v_amount, v_dummy, v_ret, v_total;
  end if;

  v_err := null;
  begin
    perform public.quote_purchase(array[v_s1], 1, null,
      jsonb_build_array(jsonb_build_object('shop_id', v_b1, 'months', 3)));
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'QuotePurchase: another account''s shop must be rejected for retention.'; end if;

  -- =========================================================================
  -- 3. Combined purchase attempt + verified application (idempotent)
  -- =========================================================================
  select attempt_id, amount_minor into v_attempt, v_amount
  from public.create_subscription_payment('purchase', array[v_s1], 1, '0712345678', null, null,
    jsonb_build_array(
      jsonb_build_object('shop_id', v_s1, 'months', 6),
      jsonb_build_object('shop_id', v_s2, 'months', 1)));
  if v_amount <> 50000 then raise exception 'Combined: amount must be 25000+25000=50000, got %.', v_amount; end if;

  select pg_catalog.count(*) into v_count from public.retention_entitlements where shop_id = v_s1;
  if v_count <> 0 then raise exception 'Combined: retention must not activate before verified payment.'; end if;
  select pg_catalog.count(*) into v_count from public.shop_subscriptions where shop_id = v_s1;
  if v_count <> 0 then raise exception 'Combined: subscription must not activate before verified payment.'; end if;

  perform pg_temp.sign_out_p10r();

  v_err := null;
  begin
    perform public.apply_verified_payment(v_attempt, 'P10RRCPT1', 25000, '254712345678');
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Combined: subscription-only amount must be refused for a combined attempt.'; end if;

  v_result := public.apply_verified_payment(v_attempt, 'P10RRCPT1', 50000, '254712345678');
  if not (v_result ->> 'applied')::boolean then raise exception 'Combined: verified payment must apply.'; end if;

  v_result := public.apply_verified_payment(v_attempt, 'P10RRCPT1', 50000, '254712345678');
  if not (v_result ->> 'duplicate')::boolean then raise exception 'Combined: replay must be a duplicate no-op.'; end if;

  select billing_period_months into v_months from public.retention_entitlements
  where shop_id = v_s1 and status = 'active';
  if v_months <> 6 then raise exception 'Combined: S1 retention must be 6 months, got %.', v_months; end if;

  select pg_catalog.count(*) into v_count from public.retention_entitlements where shop_id = v_s2;
  if v_count <> 0 then raise exception 'Combined: 1-month (free) selection must not create an entitlement row.'; end if;

  if not public.shop_is_covered(v_s1) then raise exception 'Combined: S1 must be covered after payment.'; end if;

  -- =========================================================================
  -- 4. Standalone retention repricing + free-month refusal + failed attempt
  -- =========================================================================
  perform pg_temp.sign_in_p10r(v_user_a);

  select attempt_id, amount_minor into v_attempt, v_amount
  from public.create_subscription_payment('retention_purchase', array[v_s3], 2, '0712345678', null, null);
  if v_amount <> 5000 then raise exception 'Retention: 2 months must cost 5000, got %.', v_amount; end if;

  v_err := null;
  begin
    perform public.create_subscription_payment('retention_purchase', array[v_s4], 1, '0712345678', null, null);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Retention: free 1-month standalone purchase must be refused (no payment needed).'; end if;

  select attempt_id into v_attempt
  from public.create_subscription_payment('retention_purchase', array[v_s4], 3, '0712345678', null, null);
  perform pg_temp.sign_out_p10r();
  perform public.fail_payment_attempt(v_attempt, 'Test abandonment.');
  select pg_catalog.count(*) into v_count from public.retention_entitlements where shop_id = v_s4;
  if v_count <> 0 then raise exception 'Retention: failed/abandoned payment must leave state unchanged.'; end if;

  -- Apply the 2-month S3 retention created above.
  perform pg_temp.sign_in_p10r(v_user_a);
  select attempt_id into v_attempt
  from public.create_subscription_payment('retention_purchase', array[v_s3], 2, '0712345678', null, null);
  perform pg_temp.sign_out_p10r();
  v_result := public.apply_verified_payment(v_attempt, 'P10RRET3', 5000, '254712345678');
  if not (v_result ->> 'applied')::boolean then raise exception 'Retention: S3 apply must succeed.'; end if;

  -- =========================================================================
  -- 5. Per-shop retention durations in one purchase
  -- =========================================================================
  perform pg_temp.sign_in_p10r(v_user_a);
  select attempt_id, amount_minor into v_attempt, v_amount
  from public.create_subscription_payment('retention_purchase', array[v_s5, v_s6], 1, '0712345678', null, null,
    jsonb_build_array(
      jsonb_build_object('shop_id', v_s5, 'months', 2),
      jsonb_build_object('shop_id', v_s6, 'months', 4)));
  if v_amount <> 20000 then raise exception 'Retention: per-shop 2mo+4mo must cost 20000, got %.', v_amount; end if;
  perform pg_temp.sign_out_p10r();
  v_result := public.apply_verified_payment(v_attempt, 'P10RRET56', 20000, '254712345678');
  if not (v_result ->> 'applied')::boolean then raise exception 'Retention: per-shop apply must succeed.'; end if;

  select billing_period_months into v_months from public.retention_entitlements where shop_id = v_s5;
  if v_months <> 2 then raise exception 'Retention: S5 must be 2 months, got %.', v_months; end if;
  select billing_period_months into v_months from public.retention_entitlements where shop_id = v_s6;
  if v_months <> 4 then raise exception 'Retention: S6 must be 4 months, got %.', v_months; end if;

  -- =========================================================================
  -- 6. Notifications: pending/cancellation/issue triggers + resolution
  -- =========================================================================
  select * into v_order, v_order_ref, v_dummy, v_status2, v_track_dummy
  from pg_temp.make_order_p10r(
    'p10r-order-' || v_token, v_slug1, 'Jane Muthoni', '0712345678', 'collection', null,
    jsonb_build_array(jsonb_build_object('product_id', v_p1, 'quantity', 1)), false);

  select id into v_notif from public.seller_notifications
  where dedupe_key = 'pending_order:' || v_order::text;
  if v_notif is null then raise exception 'Notify: pending order must enqueue a notification.'; end if;

  select pg_catalog.count(*) into v_count from public.seller_notifications
  where id = v_notif and shop_id = v_s1 and order_id = v_order and resolved_at is null
    and body not like '%0712%';
  if v_count <> 1 then raise exception 'Notify: pending notification must carry shop/order context without customer phone data.'; end if;

  -- Read-but-unresolved stays active.
  perform pg_temp.sign_in_p10r(v_user_a);
  perform public.mark_notification_read(v_notif);
  select is_resolved into v_resolved from public.get_seller_notification_feed(v_account_a, 50)
  where id = v_notif;
  if v_resolved then raise exception 'Notify: read-but-unresolved pending notification must remain active.'; end if;

  -- Another seller cannot read the feed.
  perform pg_temp.sign_out_p10r();
  perform pg_temp.sign_in_p10r(v_user_b);
  v_err := null;
  begin
    perform public.get_seller_notification_feed(v_account_a, 50);
  exception when others then v_err := sqlerrm;
  end;
  if v_err is null then raise exception 'Notify: cross-account feed access must be refused.'; end if;
  perform pg_temp.sign_out_p10r();

  -- Leaving pending resolves the notification (underlying state authoritative).
  update public.orders set status = 'accepted' where id = v_order;
  v_resolved := pg_temp.feed_resolved_p10r(v_account_a, v_notif, v_user_a);
  if not v_resolved then raise exception 'Notify: pending notification must resolve once the order leaves pending.'; end if;

  -- Cancellation request lifecycle.
  update public.orders
  set status = 'cancellation_requested',
      cancellation_requested_at = pg_catalog.now(),
      cancellation_return_status = 'accepted'
  where id = v_order;
  select id into v_notif from public.seller_notifications
  where dedupe_key = 'cancellation_request:' || v_order::text;
  if v_notif is null then raise exception 'Notify: cancellation request must enqueue a notification.'; end if;
  v_resolved := pg_temp.feed_resolved_p10r(v_account_a, v_notif, v_user_a);
  if v_resolved then raise exception 'Notify: cancellation notification must be active while undecided.'; end if;

  update public.orders
  set status = 'cancelled',
      cancellation_requested_at = null,
      cancellation_return_status = null
  where id = v_order;
  v_resolved := pg_temp.feed_resolved_p10r(v_account_a, v_notif, v_user_a);
  if not v_resolved then raise exception 'Notify: cancellation notification must resolve once decided.'; end if;

  -- Issue report lifecycle.
  v_issue := gen_random_uuid();
  insert into public.order_issue_reports (id, order_id, shop_id, category, description, submission_key, status)
  values (v_issue, v_order, v_s1, 'damaged', 'Widget arrived damaged.', 'p10r-issue-' || v_token, 'open');
  select id into v_notif from public.seller_notifications
  where dedupe_key = 'issue_report:' || v_issue::text;
  if v_notif is null then raise exception 'Notify: open issue report must enqueue a notification.'; end if;
  select body like '%damaged%' into v_resolved from public.seller_notifications where id = v_notif;
  if not v_resolved then raise exception 'Notify: issue notification must name the category.'; end if;

  update public.order_issue_reports set status = 'resolved' where id = v_issue;
  v_resolved := pg_temp.feed_resolved_p10r(v_account_a, v_notif, v_user_a);
  if not v_resolved then raise exception 'Notify: issue notification must resolve once the report is handled.'; end if;

  -- =========================================================================
  -- 7. Retention overview (Sales snapshot table data)
  -- =========================================================================
  perform pg_temp.sign_in_p10r(v_user_a);
  select duration_months, payment_status, amount_due_minor, due_date
    into v_dur, v_pay_status, v_due_amount, v_due
  from public.get_retention_overview(v_account_a) where shop_id = v_s1;
  if v_dur <> 6 or v_pay_status <> 'Paid' or v_due_amount <> 25000 then
    raise exception 'Overview: S1 must be 6/Paid/25000, got %/%/%.', v_dur, v_pay_status, v_due_amount;
  end if;
  if v_due <> pg_catalog.date_trunc('month', pg_catalog.now()) + interval '1 month' then
    raise exception 'Overview: due date must be the first day of next month.';
  end if;

  select duration_months, payment_status, amount_due_minor
    into v_dur, v_pay_status, v_due_amount
  from public.get_retention_overview(v_account_a) where shop_id = v_s2;
  if v_dur <> 1 or v_pay_status <> 'Free' or v_due_amount <> 0 then
    raise exception 'Overview: S2 (standard) must be 1/Free/0, got %/%/%.', v_dur, v_pay_status, v_due_amount;
  end if;

  select pg_catalog.count(*) into v_count from public.get_retention_overview(v_account_a);
  if v_count <> 6 then raise exception 'Overview: account A must have 6 shop rows, got %.', v_count; end if;
  perform pg_temp.sign_out_p10r();

  -- =========================================================================
  -- 8. Purge: failed email does not block; empty artifact never purges
  -- =========================================================================
  insert into public.orders (
    seller_account_id, shop_id, order_reference, customer_name, customer_whatsapp,
    fulfillment_method, subtotal_minor, total_minor, status, idempotency_key, submitted_at
  ) values (
    v_account_a, v_s2,
    'ORD-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 16)),
    'Jane Muthoni', '+254712345678',
    'collection', 2000, 2000, 'completed', 'p10r-purge-' || v_token,
    pg_catalog.now() - interval '40 days'
  );

  v_job := gen_random_uuid();
  insert into public.snapshot_jobs (
    id, seller_account_id, shop_id, frequency, period_start, period_end,
    status, artifact_storage_path, artifact_bytes, delivery_attempts, delivered_at
  ) values (
    v_job, v_account_a, v_s2, 'manual',
    pg_catalog.date_trunc('day', pg_catalog.now() - interval '41 days'),
    pg_catalog.date_trunc('day', pg_catalog.now() - interval '39 days'),
    'generated', 'p10r-test.csv', 500, 1, null
  );

  v_result := public.purge_eligible_records();
  select pg_catalog.count(*) into v_count from public.snapshot_jobs where id = v_job and status = 'purged';
  if v_count <> 1 then raise exception 'Purge: failed-email artifact in workspace must still purge.'; end if;
  select pg_catalog.count(*) into v_count from public.orders where shop_id = v_s2;
  if v_count <> 0 then raise exception 'Purge: detailed orders must be deleted after artifact recorded.'; end if;

  -- Empty artifact (0 bytes) must never purge.
  v_job := gen_random_uuid();
  insert into public.snapshot_jobs (
    id, seller_account_id, shop_id, frequency, period_start, period_end,
    status, artifact_storage_path, artifact_bytes, delivery_attempts
  ) values (
    v_job, v_account_a, v_s4, 'manual',
    pg_catalog.date_trunc('day', pg_catalog.now() - interval '41 days'),
    pg_catalog.date_trunc('day', pg_catalog.now() - interval '39 days'),
    'generated', 'p10r-empty.csv', 0, 2
  );
  v_result := public.purge_eligible_records();
  select pg_catalog.count(*) into v_count from public.snapshot_jobs where id = v_job and status = 'purged';
  if v_count <> 0 then raise exception 'Purge: empty artifact must never purge.'; end if;

  -- Lifecycle still runs cleanly.
  v_result := public.run_subscription_lifecycle();
  if v_result is null then raise exception 'Lifecycle: must return a summary.'; end if;

  raise notice 'PHASE10_REFINEMENT_OK';
end;
$p10r$;
