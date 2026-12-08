-- Phase 3: Shop slug generation and immutability tests.
--
-- STATUS: PREPARED, NOT EXECUTED in the current environment.
-- Requires the Phase 3 migration (202612070001_shop_slug_management.sql) applied.
-- Single transaction, rolled back.
-- Phase 2 triggers automatically create profiles, seller_accounts, and owner
-- memberships from the auth.users insert.

begin;

-- ---------------------------------------------------------------------------
-- Fixtures: a seller with a seller account (auto-created by Phase 2 triggers).
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'slug-test@tokologue-test.invalid', 'authenticated', 'authenticated');

-- ---------------------------------------------------------------------------
-- Test 1: Inserting a shop without a slug generates one.
-- ---------------------------------------------------------------------------
do $t1$
declare
  v_account uuid;
  v_shop_id uuid;
  v_slug text;
begin
  select id into v_account from public.seller_accounts
    where owner_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  insert into public.shops (seller_account_id, name)
  values (v_account, 'My Awesome Shop')
  returning id, slug into v_shop_id, v_slug;

  if v_slug is null or v_slug = '' then
    raise exception 'FAIL: slug was not generated';
  end if;

  if v_slug <> 'my-awesome-shop' then
    raise exception 'FAIL: expected slug "my-awesome-shop", got "%"', v_slug;
  end if;

  raise notice 'PASS: slug auto-generated from name';
end;
$t1$;

-- ---------------------------------------------------------------------------
-- Test 2: Names with spaces and punctuation produce normalized slugs.
-- ---------------------------------------------------------------------------
do $t2$
declare
  v_account uuid;
  v_shop_id uuid;
  v_slug text;
begin
  select id into v_account from public.seller_accounts
    where owner_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  insert into public.shops (seller_account_id, name)
  values (v_account, '  Hello, World!  ')
  returning id, slug into v_shop_id, v_slug;

  if v_slug <> 'hello-world' then
    raise exception 'FAIL: expected slug "hello-world", got "%"', v_slug;
  end if;

  raise notice 'PASS: punctuation and whitespace normalized';
end;
$t2$;

-- ---------------------------------------------------------------------------
-- Test 3: Duplicate names produce distinct slugs with numeric suffixes.
-- ---------------------------------------------------------------------------
do $t3$
declare
  v_account uuid;
  v_slug1 text;
  v_slug2 text;
  v_slug3 text;
begin
  select id into v_account from public.seller_accounts
    where owner_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  insert into public.shops (seller_account_id, name)
  values (v_account, 'Duplicate Name')
  returning slug into v_slug1;

  insert into public.shops (seller_account_id, name)
  values (v_account, 'Duplicate Name')
  returning slug into v_slug2;

  insert into public.shops (seller_account_id, name)
  values (v_account, 'Duplicate Name')
  returning slug into v_slug3;

  if v_slug1 <> 'duplicate-name' then
    raise exception 'FAIL: first slug expected "duplicate-name", got "%"', v_slug1;
  end if;

  if v_slug2 <> 'duplicate-name-2' then
    raise exception 'FAIL: second slug expected "duplicate-name-2", got "%"', v_slug2;
  end if;

  if v_slug3 <> 'duplicate-name-3' then
    raise exception 'FAIL: third slug expected "duplicate-name-3", got "%"', v_slug3;
  end if;

  raise notice 'PASS: numeric suffixes assigned for duplicates';
end;
$t3$;

-- ---------------------------------------------------------------------------
-- Test 4: Explicitly supplied valid slugs are preserved.
-- ---------------------------------------------------------------------------
do $t4$
declare
  v_account uuid;
  v_slug text;
begin
  select id into v_account from public.seller_accounts
    where owner_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  insert into public.shops (seller_account_id, name, slug)
  values (v_account, 'Custom Name', 'my-custom-slug')
  returning slug into v_slug;

  if v_slug <> 'my-custom-slug' then
    raise exception 'FAIL: explicit slug not preserved, got "%"', v_slug;
  end if;

  raise notice 'PASS: explicit slug preserved';
end;
$t4$;

-- ---------------------------------------------------------------------------
-- Test 5: Updating a shop's name does not change its slug.
-- ---------------------------------------------------------------------------
do $t5$
declare
  v_account uuid;
  v_shop_id uuid;
  v_original_slug text;
  v_new_slug text;
begin
  select id into v_account from public.seller_accounts
    where owner_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  insert into public.shops (seller_account_id, name)
  values (v_account, 'Original Name')
  returning id, slug into v_shop_id, v_original_slug;

  update public.shops
  set name = 'Completely Different Name'
  where id = v_shop_id
  returning slug into v_new_slug;

  if v_new_slug <> v_original_slug then
    raise exception 'FAIL: slug changed on name update (was "%", now "%")', v_original_slug, v_new_slug;
  end if;

  raise notice 'PASS: slug unchanged after name update';
end;
$t5$;

-- ---------------------------------------------------------------------------
-- Test 6: Directly changing a slug is rejected.
-- ---------------------------------------------------------------------------
do $t6$
declare
  v_account uuid;
  v_shop_id uuid;
  v_blocked boolean := false;
begin
  select id into v_account from public.seller_accounts
    where owner_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  insert into public.shops (seller_account_id, name)
  values (v_account, 'Slug Change Test')
  returning id into v_shop_id;

  begin
    update public.shops
    set slug = 'different-slug'
    where id = v_shop_id;
  exception when sqlstate 'P0001' then
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'FAIL: slug change was not rejected';
  end if;

  raise notice 'PASS: direct slug change rejected with P0001';
end;
$t6$;

-- ---------------------------------------------------------------------------
-- Test 7: Updating other shop fields still works.
-- ---------------------------------------------------------------------------
do $t7$
declare
  v_account uuid;
  v_shop_id uuid;
  v_updated_count int;
begin
  select id into v_account from public.seller_accounts
    where owner_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  insert into public.shops (seller_account_id, name, status)
  values (v_account, 'Status Test', 'draft')
  returning id into v_shop_id;

  update public.shops
  set name = 'Updated Name',
      status = 'published'
  where id = v_shop_id;

  get diagnostics v_updated_count = row_count;

  if v_updated_count <> 1 then
    raise exception 'FAIL: other fields could not be updated';
  end if;

  -- Verify the slug is still the original
  if (select slug from public.shops where id = v_shop_id) <> 'status-test' then
    raise exception 'FAIL: slug was altered during other field update';
  end if;

  raise notice 'PASS: other fields updatable, slug preserved';
end;
$t7$;

-- ---------------------------------------------------------------------------
-- Test 8: Existing shop slugs remain unchanged (idempotency check).
-- ---------------------------------------------------------------------------
do $t8$
declare
  v_account uuid;
  v_shop_id uuid;
  v_slug_before text;
  v_slug_after text;
begin
  select id into v_account from public.seller_accounts
    where owner_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  -- Create a shop with an explicit slug
  insert into public.shops (seller_account_id, name, slug)
  values (v_account, 'Existing Shop', 'preserved-slug')
  returning id, slug into v_shop_id, v_slug_before;

  -- Update something else
  update public.shops
  set name = 'Existing Shop Updated'
  where id = v_shop_id
  returning slug into v_slug_after;

  if v_slug_after <> v_slug_before then
    raise exception 'FAIL: existing slug changed from "%" to "%"', v_slug_before, v_slug_after;
  end if;

  if v_slug_after <> 'preserved-slug' then
    raise exception 'FAIL: explicit slug not preserved after update';
  end if;

  raise notice 'PASS: existing explicit slugs remain unchanged';
end;
$t8$;

-- ---------------------------------------------------------------------------
-- Test 9: Slug collision handling - constraint-name-specific retry.
-- ---------------------------------------------------------------------------
-- This test verifies that the slug assignment trigger handles collisions
-- on the shops_slug_key unique constraint by retrying with a numeric suffix.
-- The trigger uses GET STACKED DIAGNOSTICS to check the violated constraint
-- name and only retries for shops_slug_key; other unique violations are re-raised.
-- Since the current schema only has shops_slug_key, this test exercises the
-- happy path. A separate test with an additional unique constraint would be
-- needed to verify the re-raise behavior, but is not included here.
do $t9$
declare
  v_account uuid;
  v_shop_id uuid;
  v_slug text;
begin
  select id into v_account from public.seller_accounts
    where owner_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  -- Create first shop
  insert into public.shops (seller_account_id, name)
  values (v_account, 'Collision Test')
  returning id, slug into v_shop_id, v_slug;

  -- Create second shop with same name - should get -2 suffix
  insert into public.shops (seller_account_id, name)
  values (v_account, 'Collision Test')
  returning slug into v_slug;

  if v_slug <> 'collision-test-2' then
    raise exception 'FAIL: expected "collision-test-2", got "%"', v_slug;
  end if;

  -- Verify both shops exist
  if (select count(*) from public.shops where seller_account_id = v_account and name = 'Collision Test') <> 2 then
    raise exception 'FAIL: both shops should exist';
  end if;

  raise notice 'PASS: slug collision handled with numeric suffix';
end;
$t9$;

rollback;

-- Phase 3 shop slug management tests completed (transaction rolled back).