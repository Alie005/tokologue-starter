-- Phase 2 (T2) profile-on-signup tests
--
-- STATUS: PREPARED, NOT EXECUTED in the current environment.
-- Requires a running Supabase/PostgreSQL instance with the Phase 2 migration
-- (202612030001_phase2_profile_on_signup.sql) applied and the auth schema.
-- Runs in a single transaction that is rolled back; leaves no data behind.
--
-- Run in the Supabase SQL Editor (staging only), or:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/profile_trigger_phase2.sql
--
-- LIMITATION: these tests insert directly into auth.users to fire the AFTER INSERT
-- trigger. A real Supabase signup goes through GoTrue (auth service), which also
-- hashes the password, sets metadata, and may run additional auth triggers. The
-- direct insert validates the profile trigger's behaviour, not the full signup
-- pipeline; confirm with one real staging Auth signup as well.
--
-- Test UUIDs use a distinctive prefix (5f2a0001-...) and test emails use the
-- tokologue-test.invalid domain (reserved .invalid TLD, cannot receive mail) to
-- avoid colliding with real accounts. A preflight check asserts all three IDs are
-- absent from auth.users before any insert.

begin;

-- 0. Preflight: all three test UUIDs must be absent from auth.users.
do $preflight$
declare
  v_hits int;
begin
  select count(*) into v_hits from auth.users
    where id in (
      '5f2a0001-0000-4000-8000-000000000001',
      '5f2a0001-0000-4000-8000-000000000002',
      '5f2a0001-0000-4000-8000-000000000009'
    );
  if v_hits <> 0 then
    raise exception 'FAIL: test UUID(s) already exist in auth.users; aborting to avoid collision';
  end if;

  raise notice 'PASS: preflight - test UUIDs are unused';
end;
$preflight$;

-- 1. New auth user creates exactly one profile whose id matches the auth id.
do $test1$
declare
  v_count int;
begin
  insert into auth.users (id, email, aud, role)
    values ('5f2a0001-0000-4000-8000-000000000001', 'tokologue-test-u1@tokologue-test.invalid', 'authenticated', 'authenticated');

  select count(*) into v_count from public.profiles
    where id = '5f2a0001-0000-4000-8000-000000000001';
  if v_count <> 1 then
    raise exception 'FAIL: expected exactly one profile for first auth user';
  end if;

  raise notice 'PASS: new auth user -> exactly one matching profile (first user)';
end;
$test1$;

-- 2. Second signup: exactly one matching profile for the second id, and the
--    first profile is neither duplicated nor modified.
do $test2$
declare
  v_before timestamptz;
  v_after timestamptz;
  v_name text;
  v_count1 int;
  v_count2 int;
begin
  select created_at into v_before from public.profiles
    where id = '5f2a0001-0000-4000-8000-000000000001';

  insert into auth.users (id, email, aud, role)
    values ('5f2a0001-0000-4000-8000-000000000002', 'tokologue-test-u2@tokologue-test.invalid', 'authenticated', 'authenticated');

  -- Exactly one profile for the second user, id matches.
  select count(*) into v_count2 from public.profiles
    where id = '5f2a0001-0000-4000-8000-000000000002';
  if v_count2 <> 1 then
    raise exception 'FAIL: expected exactly one profile for second auth user';
  end if;

  -- First profile not duplicated.
  select count(*) into v_count1 from public.profiles
    where id = '5f2a0001-0000-4000-8000-000000000001';
  if v_count1 <> 1 then
    raise exception 'FAIL: first profile duplicated by later signup';
  end if;

  -- First profile not modified.
  select created_at, display_name into v_after, v_name from public.profiles
    where id = '5f2a0001-0000-4000-8000-000000000001';
  if v_after <> v_before or v_name is not null then
    raise exception 'FAIL: first profile was modified by a later signup';
  end if;

  raise notice 'PASS: second profile created; first profile untouched';
end;
$test2$;

-- 3. Failed profile creation leaves no inconsistent auth user (transactional).
--    The forced failure is inside a PL/pgSQL exception block so the failed auth
--    insert is rolled back to its subtransaction boundary. The temporary trigger
--    and function are dropped on success; if any assertion here fails, the whole
--    outer transaction aborts and ROLLBACK guarantees cleanup regardless.
--    NOTE: distinct dollar-quote tags ($test3$ outer, $ddl$ for the EXECUTE
--    string, $fn$ for the function body) prevent the inner $$ from terminating
--    the outer DO block.
do $test3$
declare
  v_auth int;
  v_profile int;
  v_blocked boolean := false;
begin
  execute $ddl$
    create function public._tmp_fail_profile() returns trigger
    language plpgsql
    as $fn$
    begin
      if new.id = '5f2a0001-0000-4000-8000-000000000009' then
        raise exception 'forced profile failure';
      end if;
      return new;
    end;
    $fn$
  $ddl$;

  execute $ddl$
    create trigger _tmp_fail_profile_trg
      before insert on public.profiles
      for each row execute function public._tmp_fail_profile()
  $ddl$;

  begin
    insert into auth.users (id, email, aud, role)
      values ('5f2a0001-0000-4000-8000-000000000009', 'tokologue-test-u9@tokologue-test.invalid', 'authenticated', 'authenticated');
  exception when others then
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'FAIL: expected auth user insert to abort on profile failure';
  end if;

  select count(*) into v_auth from auth.users
    where id = '5f2a0001-0000-4000-8000-000000000009';
  select count(*) into v_profile from public.profiles
    where id = '5f2a0001-0000-4000-8000-000000000009';
  if v_auth <> 0 or v_profile <> 0 then
    raise exception 'FAIL: inconsistent auth user/profile after failed creation';
  end if;

  drop trigger _tmp_fail_profile_trg on public.profiles;
  drop function public._tmp_fail_profile();

  raise notice 'PASS: failed profile creation leaves no auth user or profile';
end;
$test3$;

rollback;

-- Phase 2 profile-on-signup tests completed (transaction rolled back).