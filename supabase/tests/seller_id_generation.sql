-- Phase 3 (Task 4): Seller ID generation, uniqueness, and immutability tests.
--
-- STATUS: PREPARED, NOT EXECUTED in the current environment.
-- Requires 202612090001_unique_seller_id.sql and the Phase 2 identity triggers.
-- Single transaction, rolled back.

begin;

-- Existing accounts must all have IDs in the agreed format after migration.
do $existing_accounts$
declare
  v_account_count bigint;
  v_distinct_id_count bigint;
begin
  if not exists (
    select 1
    from pg_catalog.pg_attribute
    where attrelid = 'public.seller_accounts'::regclass
      and attname = 'seller_id'
      and attnotnull
      and not attisdropped
  ) then
    raise exception 'FAIL: seller_id is not enforced as NOT NULL';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.seller_accounts'::regclass
      and conname = 'seller_accounts_seller_id_key'
      and contype = 'u'
  ) then
    raise exception 'FAIL: seller_id is not enforced as UNIQUE';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'public.seller_accounts'::regclass
      and conname = 'seller_accounts_seller_id_format_check'
      and contype = 'c'
  ) then
    raise exception 'FAIL: seller_id format is not enforced by a CHECK constraint';
  end if;

  if exists (
    select 1
    from public.seller_accounts
    where seller_id is null
       or seller_id !~ '^SEL-[0-9A-F]{16}$'
  ) then
    raise exception 'FAIL: an existing seller account has a missing or invalid Seller ID';
  end if;

  select count(*), count(distinct seller_id)
    into v_account_count, v_distinct_id_count
  from public.seller_accounts;

  if v_account_count <> v_distinct_id_count then
    raise exception 'FAIL: existing seller accounts do not have unique Seller IDs';
  end if;

  raise notice 'PASS: existing seller accounts have formatted, unique Seller IDs';
end;
$existing_accounts$;

insert into auth.users (id, email, aud, role)
values
  ('6a040001-0000-4000-8000-000000000001', 'seller-id-auto@tokologue-test.invalid', 'authenticated', 'authenticated'),
  ('6a040001-0000-4000-8000-000000000002', 'seller-id-direct@tokologue-test.invalid', 'authenticated', 'authenticated');

-- Signup-created seller accounts receive an account-level Seller ID.
do $automatic_account$
declare
  v_account_id uuid;
  v_seller_id text;
  v_owner_count int;
begin
  select id, seller_id
    into v_account_id, v_seller_id
  from public.seller_accounts
  where owner_profile_id = '6a040001-0000-4000-8000-000000000001';

  if v_account_id is null or v_seller_id !~ '^SEL-[0-9A-F]{16}$' then
    raise exception 'FAIL: signup did not create an account with a valid Seller ID';
  end if;

  select count(*) into v_owner_count
  from public.seller_account_users
  where seller_account_id = v_account_id
    and profile_id = '6a040001-0000-4000-8000-000000000001'
    and role = 'owner';

  if v_owner_count <> 1 then
    raise exception 'FAIL: Seller ID generation changed owner membership behavior';
  end if;

  raise notice 'PASS: signup-created account receives a valid Seller ID';
end;
$automatic_account$;

-- Exercise the direct seller_accounts insert path used by onboarding.
do $direct_account$
declare
  v_account_id uuid;
  v_seller_id text;
begin
  delete from public.seller_accounts
  where owner_profile_id = '6a040001-0000-4000-8000-000000000002';

  insert into public.seller_accounts (owner_profile_id, name)
  values ('6a040001-0000-4000-8000-000000000002', 'Direct Insert Test')
  returning id, seller_id into v_account_id, v_seller_id;

  if v_account_id is null or v_seller_id !~ '^SEL-[0-9A-F]{16}$' then
    raise exception 'FAIL: direct account insert did not generate a valid Seller ID';
  end if;

  if not exists (
    select 1
    from public.seller_account_users
    where seller_account_id = v_account_id
      and profile_id = '6a040001-0000-4000-8000-000000000002'
      and role = 'owner'
  ) then
    raise exception 'FAIL: direct account insert did not preserve owner membership creation';
  end if;

  raise notice 'PASS: direct account insert receives a valid Seller ID';
end;
$direct_account$;

-- Seller IDs are unique across accounts, including pre-existing accounts.
do $unique_ids$
declare
  v_account_count bigint;
  v_distinct_id_count bigint;
begin
  select count(*), count(distinct seller_id)
    into v_account_count, v_distinct_id_count
  from public.seller_accounts;

  if v_account_count <> v_distinct_id_count then
    raise exception 'FAIL: Seller IDs are not unique across seller accounts';
  end if;

  raise notice 'PASS: Seller IDs are unique across seller accounts';
end;
$unique_ids$;

-- Seller ID is immutable while ordinary account updates and multiple shops
-- continue to preserve the account's identity and relationships.
do $immutable_id_and_shops$
declare
  v_account_id uuid;
  v_owner_id uuid;
  v_seller_id text;
  v_after_id uuid;
  v_after_owner_id uuid;
  v_after_seller_id text;
  v_attempted_seller_id text;
  v_update_rejected boolean := false;
  v_owner_count int;
  v_shop_count int;
  v_account_count int;
  v_distinct_seller_id_count int;
begin
  select id, owner_profile_id, seller_id
    into v_account_id, v_owner_id, v_seller_id
  from public.seller_accounts
  where owner_profile_id = '6a040001-0000-4000-8000-000000000001';

  v_attempted_seller_id := case
    when v_seller_id = 'SEL-0000000000000000' then 'SEL-0000000000000001'
    else 'SEL-0000000000000000'
  end;

  begin
    update public.seller_accounts
    set seller_id = v_attempted_seller_id
    where id = v_account_id;
  exception when sqlstate 'P0001' then
    v_update_rejected := true;
  end;

  if not v_update_rejected then
    raise exception 'FAIL: changing Seller ID was not rejected';
  end if;

  update public.seller_accounts
  set name = 'Renamed Account Test'
  where id = v_account_id;

  insert into public.shops (seller_account_id, name)
  values
    (v_account_id, 'Seller ID Test Shop One'),
    (v_account_id, 'Seller ID Test Shop Two');

  select id, owner_profile_id, seller_id
    into v_after_id, v_after_owner_id, v_after_seller_id
  from public.seller_accounts
  where owner_profile_id = '6a040001-0000-4000-8000-000000000001';

  select count(*) into v_owner_count
  from public.seller_account_users
  where seller_account_id = v_account_id
    and profile_id = v_owner_id
    and role = 'owner';

  select count(*), count(distinct shop.seller_account_id), count(distinct account.seller_id)
    into v_shop_count, v_account_count, v_distinct_seller_id_count
  from public.shops as shop
  join public.seller_accounts as account on account.id = shop.seller_account_id
  where shop.seller_account_id = v_account_id
    and shop.name in ('Seller ID Test Shop One', 'Seller ID Test Shop Two');

  if v_after_id is distinct from v_account_id
     or v_after_owner_id is distinct from v_owner_id
     or v_after_seller_id is distinct from v_seller_id then
    raise exception 'FAIL: account identity or Seller ID changed';
  end if;

  if v_owner_count <> 1 then
    raise exception 'FAIL: account owner membership changed';
  end if;

  if v_shop_count <> 2 or v_account_count <> 1 or v_distinct_seller_id_count <> 1 then
    raise exception 'FAIL: shops no longer share their seller account and Seller ID';
  end if;

  raise notice 'PASS: Seller ID is immutable and multiple shops share the account ID';
end;
$immutable_id_and_shops$;

rollback;

-- Seller ID tests completed (transaction rolled back).
