-- Phase 1 RLS security tests
--
-- STATUS: PREPARED, NOT EXECUTED in the current environment.
-- These tests require a running Supabase/PostgreSQL instance with the Phase 1
-- migration applied and the Supabase `auth` schema available. They run inside a
-- single transaction that is rolled back, so they leave no data behind.
--
-- Run in the Supabase SQL Editor (staging only), or with psql:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_phase1.sql
--
-- The tests use `request.jwt.claims` + `role` switching so that `auth.uid()`
-- resolves to the acting user, exactly as it does for real authenticated
-- requests. `auth.users` rows are inserted with the minimum required columns.

begin;

-- ---------------------------------------------------------------------------
-- Fixtures: two sellers (A and B) with profiles.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'seller-a@example.test', 'authenticated', 'authenticated'),
  ('22222222-2222-2222-2222-222222222222', 'seller-b@example.test', 'authenticated', 'authenticated'),
  ('33333333-3333-3333-3333-333333333333', 'seller-c@example.test', 'authenticated', 'authenticated');

insert into public.profiles (id, display_name) values
  ('11111111-1111-1111-1111-111111111111', 'Seller A'),
  ('22222222-2222-2222-2222-222222222222', 'Seller B'),
  ('33333333-3333-3333-3333-333333333333', 'Seller C');

-- ---------------------------------------------------------------------------
-- Seller A: create account + shop, read own data (authorized access).
-- ---------------------------------------------------------------------------
do $$
declare
  v_account uuid;
  v_shop uuid;
  v_count int;
begin
  perform set_config('request.jwt.claims',
    '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub',
    '11111111-1111-1111-1111-111111111111', true);
  set local role authenticated;

  insert into public.seller_accounts (owner_profile_id, name)
    values ('11111111-1111-1111-1111-111111111111', 'Seller A Co');

  select id into v_account
    from public.seller_accounts
    where owner_profile_id = '11111111-1111-1111-1111-111111111111';

  insert into public.shops (seller_account_id, name, slug)
    values (v_account, 'Seller A Shop', 'seller-a-shop')
    returning id into v_shop;

  -- Owner membership was created automatically.
  select count(*) into v_count from public.seller_account_users
    where seller_account_id = v_account
      and profile_id = '11111111-1111-1111-1111-111111111111';
  if v_count <> 1 then
    raise exception 'FAIL: owner membership not created for seller A';
  end if;

  -- Authorized seller can read own shop.
  select count(*) into v_count from public.shops where id = v_shop;
  if v_count <> 1 then
    raise exception 'FAIL: seller A cannot read own shop';
  end if;

  -- Authorized seller can read own seller account.
  select count(*) into v_count from public.seller_accounts where id = v_account;
  if v_count <> 1 then
    raise exception 'FAIL: seller A cannot read own seller account';
  end if;

  raise notice 'PASS: authorized seller A access';
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- Ownership integrity on UPDATE.
-- Seller A adds Seller C as a plain member; C must not be able to reassign
-- owner_profile_id (ownership hijack), while A (owner) can still update.
-- ---------------------------------------------------------------------------
do $$
declare
  v_a_account uuid;
  v_updated int;
begin
  select id into v_a_account from public.seller_accounts
    where owner_profile_id = '11111111-1111-1111-1111-111111111111';

  -- Owner A adds C as a member (owner-only insert policy).
  perform set_config('request.jwt.claims',
    '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub',
    '11111111-1111-1111-1111-111111111111', true);
  set local role authenticated;
  insert into public.seller_account_users (seller_account_id, profile_id, role)
    values (v_a_account, '33333333-3333-3333-3333-333333333333', 'member');

  reset role;

  -- Member C attempts to hijack ownership by updating owner_profile_id.
  perform set_config('request.jwt.claims',
    '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub',
    '33333333-3333-3333-3333-333333333333', true);
  set local role authenticated;
  update public.seller_accounts
    set owner_profile_id = '33333333-3333-3333-3333-333333333333'
    where id = v_a_account;
  get diagnostics v_updated = row_count;
  if v_updated <> 0 then
    raise exception 'FAIL: member C could reassign seller account ownership';
  end if;

  reset role;

  -- Owner A can still update their own account.
  perform set_config('request.jwt.claims',
    '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub',
    '11111111-1111-1111-1111-111111111111', true);
  set local role authenticated;
  update public.seller_accounts set name = 'Seller A Co Renamed'
    where id = v_a_account;
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    raise exception 'FAIL: owner A could not update own seller account';
  end if;

  raise notice 'PASS: ownership cannot be hijacked via UPDATE';
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- Seller B: must not read or write Seller A's private data.
-- ---------------------------------------------------------------------------
do $$
declare
  v_a_account uuid := '11111111-1111-1111-1111-111111111111';
  v_count int;
  v_blocked boolean := false;
begin
  -- Discover Seller A's account id (read as superuser/owner before switching).
  select id into v_a_account from public.seller_accounts
    where owner_profile_id = '11111111-1111-1111-1111-111111111111';

  perform set_config('request.jwt.claims',
    '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub',
    '22222222-2222-2222-2222-222222222222', true);
  set local role authenticated;

  -- Cross-seller read is blocked.
  select count(*) into v_count from public.seller_accounts where id = v_a_account;
  if v_count <> 0 then
    raise exception 'FAIL: seller B can read seller A account';
  end if;

  select count(*) into v_count from public.shops
    where seller_account_id = v_a_account;
  if v_count <> 0 then
    raise exception 'FAIL: seller B can read seller A shops';
  end if;

  -- Cross-seller write is blocked by the insert WITH CHECK policy.
  begin
    insert into public.shops (seller_account_id, name, slug)
      values (v_a_account, 'Injected', 'injected-shop');
  exception when insufficient_privilege or check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller B could insert a shop into seller A account';
  end if;

  raise notice 'PASS: cross-seller isolation (seller B blocked)';
end $$;

reset role;

-- ---------------------------------------------------------------------------
-- Unauthenticated (anon): no read, no write.
-- ---------------------------------------------------------------------------
do $$
declare
  v_count int;
  v_blocked boolean := false;
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;

  -- anon SELECT shops: secure if it returns 0 rows OR lacks table privilege.
  begin
    select count(*) into v_count from public.shops;
    if v_count <> 0 then
      raise exception 'FAIL: anon can read shops';
    end if;
  exception when insufficient_privilege then
    null; -- no table privilege granted to anon: secure
  end;

  -- anon SELECT seller_accounts: secure if 0 rows OR lacks table privilege.
  begin
    select count(*) into v_count from public.seller_accounts;
    if v_count <> 0 then
      raise exception 'FAIL: anon can read seller accounts';
    end if;
  exception when insufficient_privilege then
    null; -- no table privilege granted to anon: secure
  end;

  -- anon INSERT seller_accounts: secure if rejected by RLS or by privilege.
  begin
    insert into public.seller_accounts (owner_profile_id, name)
      values ('11111111-1111-1111-1111-111111111111', 'Anon Co');
  exception when insufficient_privilege or check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: anon could create a seller account';
  end if;

  raise notice 'PASS: unauthenticated access blocked';
end $$;

reset role;

rollback;

-- Phase 1 RLS tests completed (transaction rolled back).