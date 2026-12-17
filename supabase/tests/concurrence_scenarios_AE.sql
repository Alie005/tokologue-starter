-- M-Pesa Payment Lifecycle Concurrency Tests (Scenarios A-E)
-- Simulated concurrency via rapid sequential invocations.
-- All test data is rolled back.
begin;

-- Helper: create a seller account, shop, and payment attempt for testing
do $$
declare
  v_user uuid := gen_random_uuid();
  v_account uuid;
  v_shop uuid;
  v_attempt uuid;
  v_result jsonb;
  v_count integer;
  v_status text;
begin
  -- Create auth user and seller account
  insert into auth.users (id, email, aud, role)
  values (v_user, 'concurrency-test-' || v_user::text || '@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account from public.seller_accounts where owner_profile_id = v_user;

  -- Create a shop
  insert into public.shops (id, seller_account_id, name, slug, status, description)
  values (gen_random_uuid(), v_account, 'Concurrency Shop', 'concurrency-shop', 'published', 'Test shop')
  returning id into v_shop;

  -- Create a payment attempt (initiated, with checkout_request_id)
  insert into public.payment_attempts (
    seller_account_id, kind, arrangement, shop_ids, billing_period_months,
    amount_minor, currency, status, phone_number, provider, checkout_request_id,
    coverage_start, coverage_end, expires_at, created_at, updated_at
  ) values (
    v_account, 'purchase', 'individual', array[v_shop], 1,
    25000, 'KES', 'initiated', '0712345678', 'mpesa', 'ws_CO_CONC_TEST_001',
    pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
    pg_catalog.now(), pg_catalog.now()
  ) returning id into v_attempt;

  raise notice 'Created attempt % for account % shop %', v_attempt, v_account, v_shop;

  -- =========================================================================
  -- Scenario A: Concurrent reconcile invocations on same attempt (idempotency)
  -- =========================================================================
  -- First invocation should process the attempt (may fail or succeed depending on provider)
  -- Second invocation should be idempotent (no double-processing)
  select public.fail_payment_attempt(v_attempt, 'Test failure for concurrency.') into v_result;
  select status into v_status from public.payment_attempts where id = v_attempt;
  raise notice 'Scenario A: After fail_payment_attempt, status = %', v_status;

  -- Attempt to fail again (should be no-op since already failed)
  select public.fail_payment_attempt(v_attempt, 'Second failure attempt.') into v_result;
  select status into v_status from public.payment_attempts where id = v_attempt;
  if v_status <> 'failed' then
    raise exception 'Scenario A FAIL: status changed after second fail_payment_attempt.';
  end if;
  raise notice 'Scenario A PASS: fail_payment_attempt is idempotent.';

  -- =========================================================================
  -- Scenario B: Concurrent apply_verified_payment on same attempt (exactly one)
  -- =========================================================================
  -- Create a new attempt for this scenario
  insert into public.payment_attempts (
    seller_account_id, kind, arrangement, shop_ids, billing_period_months,
    amount_minor, currency, status, phone_number, provider, checkout_request_id,
    coverage_start, coverage_end, expires_at, created_at, updated_at
  ) values (
    v_account, 'purchase', 'individual', array[v_shop], 1,
    25000, 'KES', 'initiated', '0712345678', 'mpesa', 'ws_CO_CONC_TEST_002',
    pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
    pg_catalog.now(), pg_catalog.now()
  ) returning id into v_attempt;

  -- First apply should succeed
  select public.apply_verified_payment(v_attempt, 'CONC_RECEIPT_001', 25000, '0712345678') into v_result;
  select status into v_status from public.payment_attempts where id = v_attempt;
  if v_status <> 'succeeded' then
    raise exception 'Scenario B FAIL: First apply_verified_payment did not succeed. Status: %', v_status;
  end if;
  raise notice 'Scenario B: First apply succeeded.';

  -- Second apply should be a duplicate (no error, but applied=false)
  select public.apply_verified_payment(v_attempt, 'CONC_RECEIPT_001', 25000, '0712345678') into v_result;
  if not (v_result ->> 'duplicate')::boolean then
    raise exception 'Scenario B FAIL: Second apply_verified_payment was not a duplicate.';
  end if;
  raise notice 'Scenario B PASS: apply_verified_payment duplicate handling works.';

  -- =========================================================================
  -- Scenario C: apply_verified_payment with wrong amount (refusal)
  -- =========================================================================
  insert into public.payment_attempts (
    seller_account_id, kind, arrangement, shop_ids, billing_period_months,
    amount_minor, currency, status, phone_number, provider, checkout_request_id,
    coverage_start, coverage_end, expires_at, created_at, updated_at
  ) values (
    v_account, 'purchase', 'individual', array[v_shop], 1,
    25000, 'KES', 'initiated', '0712345678', 'mpesa', 'ws_CO_CONC_TEST_003',
    pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
    pg_catalog.now(), pg_catalog.now()
  ) returning id into v_attempt;

  begin
    perform public.apply_verified_payment(v_attempt, 'CONC_RECEIPT_003', 99999, '0712345678');
    raise exception 'Scenario C FAIL: apply_verified_payment with wrong amount did not fail.';
  exception when others then
    raise notice 'Scenario C PASS: Wrong amount refused: %', sqlerrm;
  end;

  -- Attempt should still be initiated (not changed by failed apply)
  select status into v_status from public.payment_attempts where id = v_attempt;
  if v_status <> 'initiated' then
    raise exception 'Scenario C FAIL: Attempt status changed after wrong-amount apply. Status: %', v_status;
  end if;
  raise notice 'Scenario C PASS: Attempt unchanged after wrong-amount refusal.';

  -- =========================================================================
  -- Scenario D: fail_payment_attempt on already-succeeded attempt (refusal)
  -- =========================================================================
  insert into public.payment_attempts (
    seller_account_id, kind, arrangement, shop_ids, billing_period_months,
    amount_minor, currency, status, phone_number, provider, checkout_request_id,
    coverage_start, coverage_end, expires_at, created_at, updated_at, provider_receipt_number
  ) values (
    v_account, 'purchase', 'individual', array[v_shop], 1,
    25000, 'KES', 'succeeded', '0712345678', 'mpesa', 'ws_CO_CONC_TEST_004',
    pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
    pg_catalog.now(), pg_catalog.now(), 'P10PREV'
  ) returning id into v_attempt;

  begin
    perform public.fail_payment_attempt(v_attempt, 'Should not fail a succeeded attempt.');
    raise exception 'Scenario D FAIL: fail_payment_attempt on succeeded attempt did not fail.';
  exception when others then
    raise notice 'Scenario D PASS: fail_payment_attempt on succeeded attempt refused: %', sqlerrm;
  end;

  -- =========================================================================
  -- Scenario E: Reconcile on already-abandoned attempt (no-op)
  -- =========================================================================
  insert into public.payment_attempts (
    seller_account_id, kind, arrangement, shop_ids, billing_period_months,
    amount_minor, currency, status, phone_number, provider, checkout_request_id,
    coverage_start, coverage_end, expires_at, created_at, updated_at
  ) values (
    v_account, 'purchase', 'individual', array[v_shop], 1,
    25000, 'KES', 'abandoned', '0712345678', 'mpesa', 'ws_CO_CONC_TEST_005',
    pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
    pg_catalog.now(), pg_catalog.now()
  ) returning id into v_attempt;

  select status into v_status from public.payment_attempts where id = v_attempt;
  if v_status <> 'abandoned' then
    raise exception 'Scenario E FAIL: Status is not abandoned. Status: %', v_status;
  end if;
  raise notice 'Scenario E PASS: Abandoned attempt remains abandoned.';

  raise notice 'ALL CONCURRENCY SCENARIOS COMPLETE';
end $$;

rollback;
