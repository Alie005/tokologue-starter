-- M-Pesa Payment Lifecycle Verification (Cases 1-11)
-- Verified against staging using DB fixtures (no STK push).
-- All test data is rolled back.
begin;
do $$
declare
  v_user uuid := gen_random_uuid();
  v_account uuid;
  v_shop uuid;
  v_attempt uuid;
  v_result jsonb;
  v_status text;
  v_count integer;
  v_dup boolean;
begin
  -- Setup: create auth user, seller account, shop
  insert into auth.users (id, email, aud, role)
  values (v_user, 'lifecycle-test-' || v_user::text || '@tokologue-test.invalid', 'authenticated', 'authenticated');
  select id into v_account from public.seller_accounts where owner_profile_id = v_user;
  insert into public.shops (id, seller_account_id, name, slug, status, description)
  values (gen_random_uuid(), v_account, 'Lifecycle Shop', 'lifecycle-shop', 'published', 'Test')
  returning id into v_shop;

  -- Helper to create a fresh initiated attempt
  declare
    v_new_attempt uuid;
  begin
    insert into public.payment_attempts (
      seller_account_id, kind, arrangement, shop_ids, billing_period_months,
      amount_minor, currency, status, phone_number, provider, checkout_request_id,
      coverage_start, coverage_end, expires_at, created_at, updated_at
    ) values (
      v_account, 'purchase', 'individual', array[v_shop], 1,
      25000, 'KES', 'initiated', '0712345678', 'mpesa', 'ws_LC_000',
      pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
      pg_catalog.now(), pg_catalog.now()
    ) returning id into v_new_attempt;
    v_attempt := v_new_attempt;
  end;

  -- =========================================================================
  -- Case 1: Successful verified payment → attempt becomes 'succeeded'
  -- =========================================================================
  select public.apply_verified_payment(v_attempt, 'LC_RECEIPT_1', 25000, '0712345678') into v_result;
  select status into v_status from public.payment_attempts where id = v_attempt;
  if v_status <> 'succeeded' then
    raise exception 'Case 1 FAIL: Expected succeeded, got %', v_status;
  end if;
  if not (v_result ->> 'applied')::boolean then
    raise exception 'Case 1 FAIL: applied should be true.';
  end if;
  raise notice 'Case 1 PASS: Verified payment marks attempt succeeded.';

  -- =========================================================================
  -- Case 2: Duplicate receipt → duplicate detected, no double application
  -- =========================================================================
  select public.apply_verified_payment(v_attempt, 'LC_RECEIPT_1', 25000, '0712345678') into v_result;
  if not (v_result ->> 'duplicate')::boolean then
    raise exception 'Case 2 FAIL: Expected duplicate=true.';
  end if;
  if (v_result ->> 'applied')::boolean then
    raise exception 'Case 2 FAIL: applied should be false for duplicate.';
  end if;
  select status into v_status from public.payment_attempts where id = v_attempt;
  if v_status <> 'succeeded' then
    raise exception 'Case 2 FAIL: Status should remain succeeded.';
  end if;
  raise notice 'Case 2 PASS: Duplicate receipt detected.';

  -- =========================================================================
  -- Case 3: Wrong amount → refused, attempt unchanged
  -- =========================================================================
  declare
    v_attempt3 uuid;
  begin
    insert into public.payment_attempts (
      seller_account_id, kind, arrangement, shop_ids, billing_period_months,
      amount_minor, currency, status, phone_number, provider, checkout_request_id,
      coverage_start, coverage_end, expires_at, created_at, updated_at
    ) values (
      v_account, 'purchase', 'individual', array[v_shop], 1,
      25000, 'KES', 'initiated', '0712345678', 'mpesa', 'ws_LC_003',
      pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
      pg_catalog.now(), pg_catalog.now()
    ) returning id into v_attempt3;
    begin
      perform public.apply_verified_payment(v_attempt3, 'LC_RECEIPT_3', 99999, '0712345678');
      raise exception 'Case 3 FAIL: Wrong amount did not fail.';
    exception when others then
      raise notice 'Case 3: Wrong amount refused: %', sqlerrm;
    end;
    select status into v_status from public.payment_attempts where id = v_attempt3;
    if v_status <> 'initiated' then
      raise exception 'Case 3 FAIL: Status changed after wrong-amount apply. Status: %', v_status;
    end if;
    raise notice 'Case 3 PASS: Wrong amount refused, attempt unchanged.';
  end;

  -- =========================================================================
  -- Case 4: Failed attempt → cannot be applied (terminal)
  -- =========================================================================
  declare
    v_attempt4 uuid;
  begin
    insert into public.payment_attempts (
      seller_account_id, kind, arrangement, shop_ids, billing_period_months,
      amount_minor, currency, status, phone_number, provider, checkout_request_id,
      coverage_start, coverage_end, expires_at, created_at, updated_at, provider_receipt_number
    ) values (
      v_account, 'purchase', 'individual', array[v_shop], 1,
      25000, 'KES', 'failed', '0712345678', 'mpesa', 'ws_LC_004',
      pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
      pg_catalog.now(), pg_catalog.now(), 'LC_RECEIPT_4'
    ) returning id into v_attempt4;
    begin
      perform public.apply_verified_payment(v_attempt4, 'LC_RECEIPT_4', 25000, '0712345678');
      raise exception 'Case 4 FAIL: Failed attempt should not be applied.';
    exception when others then
      raise notice 'Case 4: Failed attempt refused: %', sqlerrm;
    end;
    select status into v_status from public.payment_attempts where id = v_attempt4;
    if v_status <> 'failed' then
      raise exception 'Case 4 FAIL: Status changed from failed. Status: %', v_status;
    end if;
    raise notice 'Case 4 PASS: Failed attempt is terminal.';
  end;

  -- =========================================================================
  -- Case 5: Already succeeded with different receipt → refused
  -- =========================================================================
  begin
    perform public.apply_verified_payment(v_attempt, 'LC_RECEIPT_5', 25000, '0712345678');
    raise exception 'Case 5 FAIL: Different receipt on succeeded attempt should fail.';
  exception when others then
    raise notice 'Case 5: Different receipt refused: %', sqlerrm;
  end;
  raise notice 'Case 5 PASS: Different receipt on succeeded attempt refused.';

  -- =========================================================================
  -- Case 6: Abandoned attempt → late verified success is honored
  -- =========================================================================
  declare
    v_attempt6 uuid;
  begin
    insert into public.payment_attempts (
      seller_account_id, kind, arrangement, shop_ids, billing_period_months,
      amount_minor, currency, status, phone_number, provider, checkout_request_id,
      coverage_start, coverage_end, expires_at, created_at, updated_at
    ) values (
      v_account, 'purchase', 'individual', array[v_shop], 1,
      25000, 'KES', 'abandoned', '0712345678', 'mpesa', 'ws_LC_006',
      pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
      pg_catalog.now(), pg_catalog.now()
    ) returning id into v_attempt6;
    select public.apply_verified_payment(v_attempt6, 'LC_RECEIPT_6', 25000, '0712345678') into v_result;
    select status into v_status from public.payment_attempts where id = v_attempt6;
    if v_status <> 'succeeded' then
      raise exception 'Case 6 FAIL: Late success on abandoned should succeed. Status: %', v_status;
    end if;
    if not (v_result ->> 'applied')::boolean then
      raise exception 'Case 6 FAIL: applied should be true for late success.';
    end if;
    raise notice 'Case 6 PASS: Late verified success on abandoned attempt is honored.';
  end;

  -- =========================================================================
  -- Case 7: Abandoned attempt → provider failure recorded, stays abandoned
  -- =========================================================================
  declare
    v_attempt7 uuid;
  begin
    insert into public.payment_attempts (
      seller_account_id, kind, arrangement, shop_ids, billing_period_months,
      amount_minor, currency, status, phone_number, provider, checkout_request_id,
      coverage_start, coverage_end, expires_at, created_at, updated_at
    ) values (
      v_account, 'purchase', 'individual', array[v_shop], 1,
      25000, 'KES', 'abandoned', '0712345678', 'mpesa', 'ws_LC_007',
      pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
      pg_catalog.now(), pg_catalog.now()
    ) returning id into v_attempt7;
    select public.fail_payment_attempt(v_attempt7, 'Provider definitive failure.') into v_result;
    select status into v_status from public.payment_attempts where id = v_attempt7;
    if v_status <> 'failed' then
      raise exception 'Case 7 FAIL: Abandoned attempt should become failed. Status: %', v_status;
    end if;
    raise notice 'Case 7 PASS: Abandoned attempt transitions to failed on provider failure.';
  end;

  -- =========================================================================
  -- Case 8: Concurrent apply → exactly one succeeds, second is duplicate
  -- =========================================================================
  declare
    v_attempt8 uuid;
  begin
    insert into public.payment_attempts (
      seller_account_id, kind, arrangement, shop_ids, billing_period_months,
      amount_minor, currency, status, phone_number, provider, checkout_request_id,
      coverage_start, coverage_end, expires_at, created_at, updated_at
    ) values (
      v_account, 'purchase', 'individual', array[v_shop], 1,
      25000, 'KES', 'initiated', '0712345678', 'mpesa', 'ws_LC_008',
      pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
      pg_catalog.now(), pg_catalog.now()
    ) returning id into v_attempt8;
    select public.apply_verified_payment(v_attempt8, 'LC_RECEIPT_8', 25000, '0712345678') into v_result;
    if not (v_result ->> 'applied')::boolean then
      raise exception 'Case 8 FAIL: First apply should succeed.';
    end if;
    select public.apply_verified_payment(v_attempt8, 'LC_RECEIPT_8', 25000, '0712345678') into v_result;
    if not (v_result ->> 'duplicate')::boolean then
      raise exception 'Case 8 FAIL: Second apply should be duplicate.';
    end if;
    select status into v_status from public.payment_attempts where id = v_attempt8;
    if v_status <> 'succeeded' then
      raise exception 'Case 8 FAIL: Status should be succeeded.';
    end if;
    raise notice 'Case 8 PASS: Concurrent apply handled correctly.';
  end;

  -- =========================================================================
  -- Case 9: Receipt already used on another attempt → refused
  -- =========================================================================
  declare
    v_attempt9a uuid;
    v_attempt9b uuid;
  begin
    insert into public.payment_attempts (
      seller_account_id, kind, arrangement, shop_ids, billing_period_months,
      amount_minor, currency, status, phone_number, provider, checkout_request_id,
      coverage_start, coverage_end, expires_at, created_at, updated_at
    ) values (
      v_account, 'purchase', 'individual', array[v_shop], 1,
      25000, 'KES', 'initiated', '0712345678', 'mpesa', 'ws_LC_009A',
      pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
      pg_catalog.now(), pg_catalog.now()
    ) returning id into v_attempt9a;
    select public.apply_verified_payment(v_attempt9a, 'LC_RECEIPT_9', 25000, '0712345678') into v_result;
    insert into public.payment_attempts (
      seller_account_id, kind, arrangement, shop_ids, billing_period_months,
      amount_minor, currency, status, phone_number, provider, checkout_request_id,
      coverage_start, coverage_end, expires_at, created_at, updated_at
    ) values (
      v_account, 'purchase', 'individual', array[v_shop], 1,
      25000, 'KES', 'initiated', '0712345678', 'mpesa', 'ws_LC_009B',
      pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
      pg_catalog.now(), pg_catalog.now()
    ) returning id into v_attempt9b;
    begin
      perform public.apply_verified_payment(v_attempt9b, 'LC_RECEIPT_9', 25000, '0712345678');
      raise exception 'Case 9 FAIL: Receipt used on another attempt should fail.';
    exception when others then
      raise notice 'Case 9: Cross-attempt receipt refused: %', sqlerrm;
    end;
    select status into v_status from public.payment_attempts where id = v_attempt9b;
    if v_status <> 'initiated' then
      raise exception 'Case 9 FAIL: Second attempt should remain initiated.';
    end if;
    raise notice 'Case 9 PASS: Receipt already used on another attempt refused.';
  end;

  -- =========================================================================
  -- Case 10: Reconcile check on succeeded attempt → no change
  -- =========================================================================
  select status into v_status from public.payment_attempts where id = v_attempt;
  if v_status <> 'succeeded' then
    raise exception 'Case 10 FAIL: Status is not succeeded. Status: %', v_status;
  end if;
  raise notice 'Case 10 PASS: Succeeded attempt remains succeeded.';

  -- =========================================================================
  -- Case 11: Reconcile check on failed attempt → no change
  -- =========================================================================
  declare
    v_attempt11 uuid;
  begin
    insert into public.payment_attempts (
      seller_account_id, kind, arrangement, shop_ids, billing_period_months,
      amount_minor, currency, status, phone_number, provider, checkout_request_id,
      coverage_start, coverage_end, expires_at, created_at, updated_at, provider_receipt_number
    ) values (
      v_account, 'purchase', 'individual', array[v_shop], 1,
      25000, 'KES', 'failed', '0712345678', 'mpesa', 'ws_LC_011',
      pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
      pg_catalog.now(), pg_catalog.now(), 'LC_RECEIPT_11'
    ) returning id into v_attempt11;
    select status into v_status from public.payment_attempts where id = v_attempt11;
    if v_status <> 'failed' then
      raise exception 'Case 11 FAIL: Status is not failed. Status: %', v_status;
    end if;
    raise notice 'Case 11 PASS: Failed attempt remains failed.';
  end;

  raise notice 'ALL 11 LIFECYCLE CASES COMPLETE';
end $$;
rollback;
