-- Phase 2 (T5 follow-up) seller-account backfill tests
--
-- STATUS: PREPARED, NOT EXECUTED in the current environment.
-- Requires the Phase 2 migrations applied (incl. auto seller account + backfill)
-- and the auth schema. Single transaction, rolled back.
--
-- LIMITATION: direct auth.users inserts fire the trigger chain but are not a
-- full GoTrue signup; confirm with a real staging signup as well.

begin;

-- 1. Create a profile WITHOUT a seller account (simulate pre-trigger profile),
--    and a second profile WITH an account.
do $t1$
begin
  insert into auth.users (id, email, aud, role)
    values ('5f2c0001-0000-4000-8000-000000000001', 'backfill-u1@tokologue-test.invalid', 'authenticated', 'authenticated');

  -- Remove the auto-created account (and its membership) to mimic a legacy profile.
  delete from public.seller_accounts
    where owner_profile_id = '5f2c0001-0000-4000-8000-000000000001';

  insert into auth.users (id, email, aud, role)
    values ('5f2c0001-0000-4000-8000-000000000002', 'backfill-u2@tokologue-test.invalid', 'authenticated', 'authenticated');

  raise notice 'PASS: fixtures created (u1 legacy, u2 with account)';
end;
$t1$;

-- 2. Run the backfill logic.
do $t2$
begin
  insert into public.seller_accounts (owner_profile_id, name)
  select p.id, 'My Seller Account'
  from public.profiles p
  where not exists (
    select 1 from public.seller_accounts a
    where a.owner_profile_id = p.id
  )
  on conflict (owner_profile_id) do nothing;

  raise notice 'PASS: backfill executed';
end;
$t2$;

-- 3. Legacy profile receives exactly one account + owner membership; existing account not duplicated.
do $t3$
declare
  v1 int;
  v2 int;
  v_owner int;
begin
  select count(*) into v1 from public.seller_accounts
    where owner_profile_id = '5f2c0001-0000-4000-8000-000000000001';
  select count(*) into v2 from public.seller_accounts
    where owner_profile_id = '5f2c0001-0000-4000-8000-000000000002';
  if v1 <> 1 or v2 <> 1 then
    raise exception 'FAIL: expected exactly one account per profile after backfill';
  end if;

  select count(*) into v_owner from public.seller_account_users u
    join public.seller_accounts a on a.id = u.seller_account_id
    where a.owner_profile_id = '5f2c0001-0000-4000-8000-000000000001'
      and u.role = 'owner';
  if v_owner <> 1 then
    raise exception 'FAIL: owner membership missing for backfilled account';
  end if;

  if not exists (
    select 1 from public.seller_accounts
    where owner_profile_id = '5f2c0001-0000-4000-8000-000000000001'
      and name = 'My Seller Account'
  ) then
    raise exception 'FAIL: backfilled account name incorrect';
  end if;

  raise notice 'PASS: legacy backfilled; existing account not duplicated';
end;
$t3$;

-- 4. Re-running the backfill creates no duplicates; existing account unchanged.
do $t4$
declare
  v_before_id uuid;
  v_after_id uuid;
  v1 int;
  v2 int;
begin
  select id into v_before_id from public.seller_accounts
    where owner_profile_id = '5f2c0001-0000-4000-8000-000000000002';

  insert into public.seller_accounts (owner_profile_id, name)
  select p.id, 'My Seller Account'
  from public.profiles p
  where not exists (
    select 1 from public.seller_accounts a
    where a.owner_profile_id = p.id
  )
  on conflict (owner_profile_id) do nothing;

  select count(*) into v1 from public.seller_accounts
    where owner_profile_id = '5f2c0001-0000-4000-8000-000000000001';
  select count(*) into v2 from public.seller_accounts
    where owner_profile_id = '5f2c0001-0000-4000-8000-000000000002';
  if v1 <> 1 or v2 <> 1 then
    raise exception 'FAIL: re-run created duplicates';
  end if;

  select id into v_after_id from public.seller_accounts
    where owner_profile_id = '5f2c0001-0000-4000-8000-000000000002';
  if v_after_id <> v_before_id then
    raise exception 'FAIL: existing account changed by re-run';
  end if;

  raise notice 'PASS: idempotent re-run; existing account unchanged';
end;
$t4$;

rollback;

-- Phase 2 backfill tests completed (transaction rolled back).