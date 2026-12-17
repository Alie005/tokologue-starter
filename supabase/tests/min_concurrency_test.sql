-- Minimal concurrency test
begin;
do $$
declare
  v_user uuid := gen_random_uuid();
  v_account uuid;
  v_shop uuid;
  v_attempt uuid;
  v_result jsonb;
  v_status text;
begin
  insert into auth.users (id, email, aud, role)
  values (v_user, 'min-test-' || v_user::text || '@tokologue-test.invalid', 'authenticated', 'authenticated');
  select id into v_account from public.seller_accounts where owner_profile_id = v_user;
  insert into public.shops (id, seller_account_id, name, slug, status, description)
  values (gen_random_uuid(), v_account, 'Min Shop', 'min-shop', 'published', 'Test')
  returning id into v_shop;
  insert into public.payment_attempts (
    seller_account_id, kind, arrangement, shop_ids, billing_period_months,
    amount_minor, currency, status, phone_number, provider, checkout_request_id,
    coverage_start, coverage_end, expires_at, created_at, updated_at
  ) values (
    v_account, 'purchase', 'individual', array[v_shop], 1,
    25000, 'KES', 'initiated', '0712345678', 'mpesa', 'ws_CO_MIN_001',
    pg_catalog.now(), pg_catalog.now() + interval '1 month', pg_catalog.now() + interval '30 minutes',
    pg_catalog.now(), pg_catalog.now()
  ) returning id into v_attempt;
  select public.fail_payment_attempt(v_attempt, 'Test failure.') into v_result;
  select status into v_status from public.payment_attempts where id = v_attempt;
  raise notice 'Status after fail: %', v_status;
  select public.fail_payment_attempt(v_attempt, 'Second failure.') into v_result;
  select status into v_status from public.payment_attempts where id = v_attempt;
  raise notice 'Status after second fail: %', v_status;
end $$;
rollback;
