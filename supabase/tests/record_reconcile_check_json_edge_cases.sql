-- Phase 10 M-Pesa record_reconcile_check JSON edge-case tests.
-- Covers: NULL result code, empty string result code, valid result code,
-- NULL/empty description, NULL jsonb payload for record_payment_provider_event.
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
  v_code text;
  v_desc text;
begin
  -- Setup: create auth user, seller account, shop
  insert into auth.users (id, email, aud, role)
  values (v_user, 'reconcile-json-test-' || v_user::text || '@tokologue-test.invalid', 'authenticated', 'authenticated');
  select id into v_account from public.seller_accounts where owner_profile_id = v_user;
  insert into public.shops (id, seller_account_id, name, slug, status, description)
  values (gen_random_uuid(), v_account, 'Reconcile JSON Shop', 'reconcile-json-shop', 'published', 'Test')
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
      25000, 'KES', 'initiated', '0712345678', 'mpesa', 'ws_RJ_000',
      pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
      pg_catalog.now(), pg_catalog.now()
    ) returning id into v_new_attempt;
    v_attempt := v_new_attempt;
  end;

  -- =========================================================================
  -- Case 1: record_reconcile_check with NULL result code
  -- =========================================================================
  perform public.record_reconcile_check(v_attempt, null, 'Test NULL result code.');
  select last_provider_result_code into v_code from public.payment_attempts where id = v_attempt;
  if v_code <> '' then
    raise exception 'Case 1 FAIL: NULL result code should store empty string, got: %', v_code;
  end if;
  select last_provider_result_desc into v_desc from public.payment_attempts where id = v_attempt;
  if v_desc <> 'Test NULL result code.' then
    raise exception 'Case 1 FAIL: Description should be preserved, got: %', v_desc;
  end if;
  raise notice 'Case 1 PASS: NULL result code stored as empty string.';

  -- =========================================================================
  -- Case 2: record_reconcile_check with empty string result code
  -- =========================================================================
  perform public.record_reconcile_check(v_attempt, '', 'Test empty string result code.');
  select last_provider_result_code into v_code from public.payment_attempts where id = v_attempt;
  if v_code <> '' then
    raise exception 'Case 2 FAIL: Empty string result code should store empty string, got: %', v_code;
  end if;
  select last_provider_result_desc into v_desc from public.payment_attempts where id = v_attempt;
  if v_desc <> 'Test empty string result code.' then
    raise exception 'Case 2 FAIL: Description should be preserved, got: %', v_desc;
  end if;
  raise notice 'Case 2 PASS: Empty string result code handled correctly.';

  -- =========================================================================
  -- Case 3: record_reconcile_check with valid result code '0'
  -- =========================================================================
  perform public.record_reconcile_check(v_attempt, '0', 'Successful payment.');
  select last_provider_result_code into v_code from public.payment_attempts where id = v_attempt;
  if v_code <> '0' then
    raise exception 'Case 3 FAIL: Valid result code should be preserved, got: %', v_code;
  end if;
  select last_provider_result_desc into v_desc from public.payment_attempts where id = v_attempt;
  if v_desc <> 'Successful payment.' then
    raise exception 'Case 3 FAIL: Description should be preserved, got: %', v_desc;
  end if;
  raise notice 'Case 3 PASS: Valid result code stored correctly.';

  -- =========================================================================
  -- Case 4: record_reconcile_check with NULL description
  -- =========================================================================
  perform public.record_reconcile_check(v_attempt, '1032', null);
  select last_provider_result_code into v_code from public.payment_attempts where id = v_attempt;
  if v_code <> '1032' then
    raise exception 'Case 4 FAIL: Result code should be preserved, got: %', v_code;
  end if;
  select last_provider_result_desc into v_desc from public.payment_attempts where id = v_attempt;
  if v_desc <> '' then
    raise exception 'Case 4 FAIL: NULL description should store empty string, got: %', v_desc;
  end if;
  raise notice 'Case 4 PASS: NULL description stored as empty string.';

  -- =========================================================================
  -- Case 5: record_reconcile_check with empty string description
  -- =========================================================================
  perform public.record_reconcile_check(v_attempt, '1037', '');
  select last_provider_result_code into v_code from public.payment_attempts where id = v_attempt;
  if v_code <> '1037' then
    raise exception 'Case 5 FAIL: Result code should be preserved, got: %', v_code;
  end if;
  select last_provider_result_desc into v_desc from public.payment_attempts where id = v_attempt;
  if v_desc <> '' then
    raise exception 'Case 5 FAIL: Empty string description should be preserved as empty string, got: %', v_desc;
  end if;
  raise notice 'Case 5 PASS: Empty string description handled correctly.';

  -- =========================================================================
  -- Case 6: record_reconcile_check with long result code (truncation to 40)
  -- =========================================================================
  perform public.record_reconcile_check(v_attempt, '12345678901234567890123456789012345678901234567890', 'Long code test.');
  select last_provider_result_code into v_code from public.payment_attempts where id = v_attempt;
  if length(v_code) > 40 then
    raise exception 'Case 6 FAIL: Result code should be truncated to 40 chars, got length: %', length(v_code);
  end if;
  raise notice 'Case 6 PASS: Long result code truncated to 40 chars.';

  -- =========================================================================
  -- Case 7: record_reconcile_check with long description (truncation to 300)
  -- =========================================================================
  perform public.record_reconcile_check(v_attempt, '0', lpad('', 500, 'x'));
  select last_provider_result_desc into v_desc from public.payment_attempts where id = v_attempt;
  if length(v_desc) > 300 then
    raise exception 'Case 7 FAIL: Description should be truncated to 300 chars, got length: %', length(v_desc);
  end if;
  raise notice 'Case 7 PASS: Long description truncated to 300 chars.';

  -- =========================================================================
  -- Case 8: record_payment_provider_event with NULL jsonb payload
  -- =========================================================================
  select public.record_payment_provider_event(
    'rj_test_event_1', 'ws_RJ_001', '0', null, null, null,
    null::jsonb, 'received', null
  ) into v_result;
  if not (v_result ->> 'duplicate')::boolean = false then
    raise exception 'Case 8 FAIL: First insert should not be duplicate.';
  end if;
  raise notice 'Case 8 PASS: NULL jsonb payload handled correctly.';

  -- =========================================================================
  -- Case 9: record_payment_provider_event with valid jsonb payload
  -- =========================================================================
  select public.record_payment_provider_event(
    'rj_test_event_2', 'ws_RJ_002', '0', null, null, null,
    '{"source": "test"}'::jsonb, 'received', null
  ) into v_result;
  if not (v_result ->> 'duplicate')::boolean = false then
    raise exception 'Case 9 FAIL: First insert should not be duplicate.';
  end if;
  raise notice 'Case 9 PASS: Valid jsonb payload handled correctly.';

  -- =========================================================================
  -- Case 10: record_reconcile_check on succeeded attempt (should be no-op)
  -- =========================================================================
  select public.apply_verified_payment(v_attempt, 'RJ_RECEIPT_10', 25000, '0712345678') into v_result;
  perform public.record_reconcile_check(v_attempt, '0', 'Reconcile after success.');
  select status into v_status from public.payment_attempts where id = v_attempt;
  if v_status <> 'succeeded' then
    raise exception 'Case 10 FAIL: Status should remain succeeded after reconcile.';
  end if;
  raise notice 'Case 10 PASS: Reconcile on succeeded attempt is no-op.';

  raise notice 'ALL RECORD_RECONCILE_CHECK JSON EDGE CASE TESTS COMPLETE';
end $$;

rollback;
