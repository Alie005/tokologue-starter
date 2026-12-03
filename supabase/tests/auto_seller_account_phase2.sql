-- Phase 2 (T5 correction) automatic seller-account tests
--
-- STATUS: PREPARED, NOT EXECUTED in the current environment.
-- Requires the Phase 2 migrations applied (profile-on-signup, unique owner,
-- auto seller account) and the auth schema. Single transaction, rolled back.
--
-- LIMITATION: direct auth.users inserts fire the trigger chain but are not a
-- full GoTrue signup; confirm with a real staging signup as well.

begin;

-- 1. New profile -> exactly one seller account with the correct owner id.
do $t1$
declare
  v_count int;
begin
  insert into auth.users (id, email, aud, role)
    values ('5f2b0001-0000-4000-8000-000000000001', 'auto-u1@tokologue-test.invalid', 'authenticated', 'authenticated');

  select count(*) into v_count from public.seller_accounts
    where owner_profile_id = '5f2b0001-0000-4000-8000-000000000001';
  if v_count <> 1 then
    raise exception 'FAIL: expected exactly one seller account for new profile';
  end if;

  if not exists (
    select 1 from public.seller_accounts
    where owner_profile_id = '5f2b0001-0000-4000-8000-000000000001'
      and name = 'My Seller Account'
  ) then
    raise exception 'FAIL: default seller account name not applied';
  end if;

  raise notice 'PASS: profile -> one seller account with correct owner id';
end;
$t1$;

-- 2. Existing trigger creates exactly one owner membership.
do $t2$
declare
  v_count int;
begin
  select count(*) into v_count from public.seller_account_users u
    join public.seller_accounts a on a.id = u.seller_account_id
    where a.owner_profile_id = '5f2b0001-0000-4000-8000-000000000001'
      and u.role = 'owner';
  if v_count <> 1 then
    raise exception 'FAIL: expected exactly one owner membership';
  end if;

  raise notice 'PASS: exactly one owner membership';
end;
$t2$;

-- 3. Repeated creation attempts do not duplicate (unique constraint).
do $t3$
declare
  v_count int;
  v_blocked boolean := false;
begin
  begin
    insert into public.seller_accounts (owner_profile_id, name)
      values ('5f2b0001-0000-4000-8000-000000000001', 'Duplicate');
  exception when unique_violation then
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'FAIL: duplicate seller account insert was not blocked';
  end if;

  select count(*) into v_count from public.seller_accounts
    where owner_profile_id = '5f2b0001-0000-4000-8000-000000000001';
  if v_count <> 1 then
    raise exception 'FAIL: duplicate attempt created extra accounts';
  end if;

  raise notice 'PASS: duplicate creation blocked by unique constraint';
end;
$t3$;

-- 4. Existing accounts are not duplicated by later signups.
do $t4$
declare
  v1 int;
  v2 int;
begin
  insert into auth.users (id, email, aud, role)
    values ('5f2b0001-0000-4000-8000-000000000002', 'auto-u2@tokologue-test.invalid', 'authenticated', 'authenticated');

  select count(*) into v1 from public.seller_accounts
    where owner_profile_id = '5f2b0001-0000-4000-8000-000000000001';
  select count(*) into v2 from public.seller_accounts
    where owner_profile_id = '5f2b0001-0000-4000-8000-000000000002';
  if v1 <> 1 or v2 <> 1 then
    raise exception 'FAIL: later signup duplicated or missed accounts';
  end if;

  raise notice 'PASS: existing accounts not duplicated';
end;
$t4$;

-- 5. Forced seller-account failure rolls back profile creation.
do $t5$
declare
  v_auth int;
  v_profile int;
  v_account int;
  v_blocked boolean := false;
begin
  execute $ddl$
    create function public._tmp_fail_account() returns trigger
    language plpgsql
    as $fn$
    begin
      if new.owner_profile_id = '5f2b0001-0000-4000-8000-000000000009' then
        raise exception 'forced account failure';
      end if;
      return new;
    end;
    $fn$
  $ddl$;

  execute $ddl$
    create trigger _tmp_fail_account_trg
      before insert on public.seller_accounts
      for each row execute function public._tmp_fail_account()
  $ddl$;

  begin
    insert into auth.users (id, email, aud, role)
      values ('5f2b0001-0000-4000-8000-000000000009', 'auto-u9@tokologue-test.invalid', 'authenticated', 'authenticated');
  exception when others then
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'FAIL: expected auth insert to abort on account failure';
  end if;

  select count(*) into v_auth from auth.users where id = '5f2b0001-0000-4000-8000-000000000009';
  select count(*) into v_profile from public.profiles where id = '5f2b0001-0000-4000-8000-000000000009';
  select count(*) into v_account from public.seller_accounts
    where owner_profile_id = '5f2b0001-0000-4000-8000-000000000009';
  if v_auth <> 0 or v_profile <> 0 or v_account <> 0 then
    raise exception 'FAIL: inconsistent rows after forced account failure';
  end if;

  drop trigger _tmp_fail_account_trg on public.seller_accounts;
  drop function public._tmp_fail_account();

  raise notice 'PASS: forced account failure rolls back profile creation';
end;
$t5$;

rollback;

-- Phase 2 auto seller-account tests completed (transaction rolled back).