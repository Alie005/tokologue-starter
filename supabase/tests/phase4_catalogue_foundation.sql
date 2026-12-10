-- Phase 4 catalogue foundation tests.
--
-- Requires Phase 4 migrations 202612110001-202612110007 applied.
-- Single transaction, rolled back. Safe to run in Supabase SQL Editor:
-- role switching and JWT-claim simulation are used exactly as in the
-- Phase 1 RLS tests. All assertions are scoped to fixtures created here
-- (fixed UUIDs), so pre-existing staging data cannot affect counts.

begin;

-- ---------------------------------------------------------------------------
-- Fixtures.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, aud, role) values
  ('f0000000-0000-4000-8000-000000000001', 'phase4-a@tokologue-test.invalid', 'authenticated', 'authenticated'),
  ('f0000000-0000-4000-8000-000000000002', 'phase4-b@tokologue-test.invalid', 'authenticated', 'authenticated');

insert into public.platform_categories (id, name, slug, is_active)
values ('f1000000-0000-4000-8000-000000000001', 'Phase4 Test Category', 'phase4-test-category', true);

insert into public.shops (id, seller_account_id, name, slug, status) values
  (
    'f2000000-0000-4000-8000-000000000001',
    (select id from public.seller_accounts where owner_profile_id = 'f0000000-0000-4000-8000-000000000001'),
    'Phase4 A Published Shop', 'phase4-a-pub', 'published'
  ),
  (
    'f2000000-0000-4000-8000-000000000002',
    (select id from public.seller_accounts where owner_profile_id = 'f0000000-0000-4000-8000-000000000001'),
    'Phase4 A Draft Shop', 'phase4-a-draft', 'draft'
  ),
  (
    'f2000000-0000-4000-8000-000000000003',
    (select id from public.seller_accounts where owner_profile_id = 'f0000000-0000-4000-8000-000000000002'),
    'Phase4 B Published Shop', 'phase4-b-pub', 'published'
  );

-- ---------------------------------------------------------------------------
-- Test 1: Shop-created categories are isolated per shop/seller.
-- ---------------------------------------------------------------------------
do $t1$
declare
  v_blocked boolean := false;
  v_count int;
begin
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000001', true);
  set local role authenticated;

  insert into public.shop_categories (id, shop_id, name, slug)
  values ('f3000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001', 'Widgets', 'widgets');

  reset role;
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000002', true);
  set local role authenticated;

  select count(*) into v_count from public.shop_categories
    where shop_id = 'f2000000-0000-4000-8000-000000000001';
  if v_count <> 0 then
    raise exception 'FAIL: seller B can read seller A shop categories';
  end if;

  begin
    insert into public.shop_categories (id, shop_id, name, slug)
    values ('f3000000-0000-4000-8000-000000000099', 'f2000000-0000-4000-8000-000000000001', 'Injected', 'injected');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller B could create a category in seller A shop';
  end if;

  raise notice 'PASS: shop category isolation';
end;
$t1$;
reset role;

-- ---------------------------------------------------------------------------
-- Test 2: Product creation is shop-scoped; shop_id is immutable.
-- ---------------------------------------------------------------------------
do $t2$
declare
  v_blocked boolean := false;
  v_count int;
  v_shop uuid;
begin
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000001', true);
  set local role authenticated;

  insert into public.products (id, shop_id, platform_category_id, shop_category_id, title, description, price_minor)
  values
    ('f4000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000001',
     'f1000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
     'Lifecycle Widget', 'A widget used for lifecycle tests', 123456),
    ('f4000000-0000-4000-8000-000000000002', 'f2000000-0000-4000-8000-000000000002',
     null, null, 'Draft Shop Product', null, 1000),
    ('f4000000-0000-4000-8000-000000000003', 'f2000000-0000-4000-8000-000000000001',
     'f1000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
     'Blue Widget', 'The public widget', 250000),
    ('f4000000-0000-4000-8000-000000000004', 'f2000000-0000-4000-8000-000000000001',
     null, null, 'Hidden Widget', null, 300000),
    ('f4000000-0000-4000-8000-000000000005', 'f2000000-0000-4000-8000-000000000001',
     null, null, 'Archived Widget', null, 400000),
    ('f4000000-0000-4000-8000-000000000006', 'f2000000-0000-4000-8000-000000000001',
     null, null, 'Cheap Thing', null, 100),
    ('f4000000-0000-4000-8000-000000000007', 'f2000000-0000-4000-8000-000000000001',
     null, null, 'Image Test Product', null, 500);

  begin
    insert into public.products (id, shop_id, title, price_minor)
    values ('f4000000-0000-4000-8000-000000000099', 'f2000000-0000-4000-8000-000000000003', 'Injected', 1);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller A could create a product in seller B shop';
  end if;

  -- shop_id cannot be changed by update.
  begin
    update public.products
    set shop_id = 'f2000000-0000-4000-8000-000000000003'
    where id = 'f4000000-0000-4000-8000-000000000001';
  exception when others then
    null;
  end;
  select shop_id into v_shop from public.products
    where id = 'f4000000-0000-4000-8000-000000000001';
  if v_shop <> 'f2000000-0000-4000-8000-000000000001' then
    raise exception 'FAIL: product shop_id was changed by update';
  end if;

  reset role;
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000002', true);
  set local role authenticated;
  select count(*) into v_count from public.products
    where shop_id = 'f2000000-0000-4000-8000-000000000001';
  if v_count <> 0 then
    raise exception 'FAIL: seller B can read seller A products';
  end if;

  raise notice 'PASS: product creation shop scoping and shop immutability';
end;
$t2$;
reset role;

-- ---------------------------------------------------------------------------
-- Test 3: Publication prerequisites are enforced by the database trigger.
-- ---------------------------------------------------------------------------
do $t3$
declare
  v_blocked boolean := false;
  v_status text;
  v_published_at timestamptz;
begin
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000001', true);
  set local role authenticated;

  -- Product in a draft shop cannot be published.
  begin
    update public.products set status = 'published'
    where id = 'f4000000-0000-4000-8000-000000000002';
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: product in draft shop was published';
  end if;

  -- Products cannot be inserted directly as published.
  v_blocked := false;
  begin
    insert into public.products (id, shop_id, title, price_minor, status)
    values ('f4000000-0000-4000-8000-000000000098', 'f2000000-0000-4000-8000-000000000001', 'Sneaky', 1, 'published');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: product inserted directly as published';
  end if;

  -- Valid publication succeeds and stamps published_at.
  update public.products set status = 'published'
  where id = 'f4000000-0000-4000-8000-000000000001'
  returning status, published_at into v_status, v_published_at;
  if v_status <> 'published' or v_published_at is null then
    raise exception 'FAIL: valid publication did not succeed with published_at';
  end if;

  raise notice 'PASS: publication prerequisites enforced';
end;
$t3$;
reset role;

-- ---------------------------------------------------------------------------
-- Test 4: Hide, archive/restore, and historical-safe deletion lifecycle.
-- ---------------------------------------------------------------------------
do $t4$
declare
  v_blocked boolean := false;
  v_status text;
begin
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000001', true);
  set local role authenticated;

  update public.products set status = 'hidden'
  where id = 'f4000000-0000-4000-8000-000000000001';
  select status into v_status from public.products where id = 'f4000000-0000-4000-8000-000000000001';
  if v_status <> 'hidden' then
    raise exception 'FAIL: hide transition failed';
  end if;

  update public.products set status = 'published'
  where id = 'f4000000-0000-4000-8000-000000000001';

  update public.products set status = 'archived'
  where id = 'f4000000-0000-4000-8000-000000000001';
  select status into v_status from public.products where id = 'f4000000-0000-4000-8000-000000000001';
  if v_status <> 'archived' then
    raise exception 'FAIL: archive transition failed';
  end if;

  update public.products set status = 'draft'
  where id = 'f4000000-0000-4000-8000-000000000001';
  select status into v_status from public.products where id = 'f4000000-0000-4000-8000-000000000001';
  if v_status <> 'draft' then
    raise exception 'FAIL: restore-to-draft transition failed';
  end if;

  update public.products set status = 'published'
  where id = 'f4000000-0000-4000-8000-000000000001';

  -- Another seller cannot delete this product.
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000002', true);
  set local role authenticated;
  begin
    perform public.seller_delete_product('f4000000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller B deleted seller A product';
  end if;

  -- Owner deletion is a soft delete; repeating it is a safe no-op.
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000001', true);
  set local role authenticated;
  perform public.seller_delete_product('f4000000-0000-4000-8000-000000000001');
  perform public.seller_delete_product('f4000000-0000-4000-8000-000000000001');
  select status into v_status from public.products where id = 'f4000000-0000-4000-8000-000000000001';
  if v_status <> 'deleted' then
    raise exception 'FAIL: product soft deletion failed';
  end if;

  raise notice 'PASS: hide/archive/restore/delete lifecycle';
end;
$t4$;
reset role;

-- ---------------------------------------------------------------------------
-- Test 5: Image limit (8), primary uniqueness, path binding, size checks.
-- ---------------------------------------------------------------------------
do $t5$
declare
  v_shop text := 'f2000000-0000-4000-8000-000000000001';
  v_product uuid := 'f4000000-0000-4000-8000-000000000003';
  v_image uuid;
  v_blocked boolean := false;
  v_count int;
  i int;
begin
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000001', true);
  set local role authenticated;

  for i in 1..8 loop
    v_image := ('f5000000-0000-4000-8000-00000000000' || i)::uuid;
    insert into public.product_images
      (id, product_id, storage_path, mime_type, size_bytes, width, height, sort_order, is_primary, status)
    values
      (v_image, v_product, v_shop || '/' || v_product || '/' || v_image || '.jpg',
       'image/jpeg', 1024, 800, 600, i, i = 1, 'ready');
  end loop;

  -- Ninth image is rejected by the database.
  begin
    insert into public.product_images
      (id, product_id, storage_path, mime_type, size_bytes, width, height, sort_order, is_primary, status)
    values
      ('f5000000-0000-4000-8000-000000000009', v_product,
       v_shop || '/' || v_product || '/f5000000-0000-4000-8000-000000000009.jpg',
       'image/jpeg', 1024, 800, 600, 9, false, 'ready');
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: ninth product image was accepted';
  end if;

  -- Exactly one primary remains after switching primary.
  update public.product_images set is_primary = true
  where id = 'f5000000-0000-4000-8000-000000000002';
  select count(*) into v_count from public.product_images
  where product_id = v_product and is_primary;
  if v_count <> 1 then
    raise exception 'FAIL: expected exactly one primary image, got %', v_count;
  end if;

  -- Oversized image metadata is rejected on a fresh product.
  v_blocked := false;
  begin
    insert into public.product_images
      (id, product_id, storage_path, mime_type, size_bytes, width, height, sort_order, is_primary, status)
    values
      ('f5000000-0000-4000-8000-000000000010', 'f4000000-0000-4000-8000-000000000007',
       v_shop || '/f4000000-0000-4000-8000-000000000007/f5000000-0000-4000-8000-000000000010.jpg',
       'image/jpeg', 6000000, 800, 600, 0, true, 'ready');
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: oversized image metadata was accepted';
  end if;

  -- Another seller cannot add images to this product.
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000002', true);
  set local role authenticated;
  v_blocked := false;
  begin
    insert into public.product_images
      (id, product_id, storage_path, mime_type, size_bytes, width, height, sort_order, is_primary, status)
    values
      ('f5000000-0000-4000-8000-000000000011', 'f4000000-0000-4000-8000-000000000007',
       v_shop || '/f4000000-0000-4000-8000-000000000007/f5000000-0000-4000-8000-000000000011.jpg',
       'image/jpeg', 1024, 800, 600, 0, false, 'ready');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller B added an image to seller A product';
  end if;

  raise notice 'PASS: product image limits and ownership';
end;
$t5$;
reset role;

-- ---------------------------------------------------------------------------
-- Test 6: Variants belong to their product; attributes and SKU validated.
-- ---------------------------------------------------------------------------
do $t6$
declare
  v_product uuid;
  v_blocked boolean := false;
begin
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000001', true);
  set local role authenticated;

  insert into public.product_variants (id, product_id, name, sku, attributes, price_minor, sort_order)
  values
    ('f6000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-000000000003',
     'Large', 'WIDGET-L', '{"Size":"Large"}'::jsonb, 260000, 1),
    ('f6000000-0000-4000-8000-000000000002', 'f4000000-0000-4000-8000-000000000003',
     'Small', 'WIDGET-S', '{"Size":"Small"}'::jsonb, 240000, 2);

  begin
    insert into public.product_variants (id, product_id, name, sku, attributes, price_minor, sort_order)
    values ('f6000000-0000-4000-8000-000000000099', 'f4000000-0000-4000-8000-000000000003',
            'Duplicate SKU', 'widget-l', '{"Size":"Medium"}'::jsonb, 100, 3);
  exception when unique_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: duplicate variant SKU was accepted';
  end if;

  v_blocked := false;
  begin
    insert into public.product_variants (id, product_id, name, attributes, sort_order)
    values ('f6000000-0000-4000-8000-000000000098', 'f4000000-0000-4000-8000-000000000003',
            'Bad Attributes', '{"Size": 3}'::jsonb, 3);
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: non-string variant attribute was accepted';
  end if;

  -- A variant cannot be moved to another product.
  begin
    update public.product_variants
    set product_id = 'f4000000-0000-4000-8000-000000000002'
    where id = 'f6000000-0000-4000-8000-000000000001';
  exception when others then
    null;
  end;
  select product_id into v_product from public.product_variants
  where id = 'f6000000-0000-4000-8000-000000000001';
  if v_product <> 'f4000000-0000-4000-8000-000000000003' then
    raise exception 'FAIL: variant was reassigned to another product';
  end if;

  -- Another seller cannot add variants to this product.
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000002', true);
  set local role authenticated;
  v_blocked := false;
  begin
    insert into public.product_variants (id, product_id, name, attributes, sort_order)
    values ('f6000000-0000-4000-8000-000000000097', 'f4000000-0000-4000-8000-000000000003',
            'Injected', '{"Size":"Huge"}'::jsonb, 9);
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller B added a variant to seller A product';
  end if;

  raise notice 'PASS: product variant ownership and validation';
end;
$t6$;
reset role;

-- ---------------------------------------------------------------------------
-- Test 7: Prepare public states (publish/hide/archive/cheap).
-- ---------------------------------------------------------------------------
do $t7$
begin
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000001', true);
  set local role authenticated;

  update public.products set status = 'published'
  where id in (
    'f4000000-0000-4000-8000-000000000003',
    'f4000000-0000-4000-8000-000000000004',
    'f4000000-0000-4000-8000-000000000005',
    'f4000000-0000-4000-8000-000000000006'
  );
  update public.products set status = 'hidden'
  where id = 'f4000000-0000-4000-8000-000000000004';
  update public.products set status = 'archived'
  where id = 'f4000000-0000-4000-8000-000000000005';

  raise notice 'PASS: public fixture states prepared';
end;
$t7$;
reset role;

-- ---------------------------------------------------------------------------
-- Test 8: Public RPCs expose only published products of published shops.
-- ---------------------------------------------------------------------------
do $t8$
declare
  v_count int;
  v_first uuid;
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;

  select count(*) into v_count from public.list_public_products('phase4-a-pub')
  where product_id = 'f4000000-0000-4000-8000-000000000003';
  if v_count <> 1 then
    raise exception 'FAIL: published public product missing';
  end if;

  select count(*) into v_count from public.list_public_products('phase4-a-pub')
  where product_id in (
    'f4000000-0000-4000-8000-000000000001',
    'f4000000-0000-4000-8000-000000000004',
    'f4000000-0000-4000-8000-000000000005',
    'f4000000-0000-4000-8000-000000000007'
  );
  if v_count <> 0 then
    raise exception 'FAIL: deleted/hidden/archived/draft product leaked publicly';
  end if;

  select count(*) into v_count from public.list_public_products('phase4-a-draft');
  if v_count <> 0 then
    raise exception 'FAIL: products of a draft shop leaked publicly';
  end if;

  select count(*) into v_count from public.get_public_product(
    'phase4-a-pub', 'f4000000-0000-4000-8000-000000000004');
  if v_count <> 0 then
    raise exception 'FAIL: hidden product resolved by public detail RPC';
  end if;

  select count(*) into v_count from public.list_public_products('phase4-a-pub', 'widget')
  where product_id = 'f4000000-0000-4000-8000-000000000003';
  if v_count <> 1 then
    raise exception 'FAIL: public search did not find Blue Widget';
  end if;

  select product_id into v_first
  from public.list_public_products('phase4-a-pub', null, null, null, 'price_asc', 1, 0);
  if v_first <> 'f4000000-0000-4000-8000-000000000006' then
    raise exception 'FAIL: public price sort did not return cheapest first';
  end if;

  select count(*) into v_count from public.list_public_product_images(
    'phase4-a-pub', 'f4000000-0000-4000-8000-000000000003');
  if v_count <> 8 then
    raise exception 'FAIL: expected 8 public images, got %', v_count;
  end if;

  select count(*) into v_count from public.list_public_product_variants(
    'phase4-a-pub', 'f4000000-0000-4000-8000-000000000003');
  if v_count <> 2 then
    raise exception 'FAIL: expected 2 public variants, got %', v_count;
  end if;

  raise notice 'PASS: public catalogue visibility, search, and sorting';
end;
$t8$;
reset role;

-- ---------------------------------------------------------------------------
-- Test 9: Seller catalogue RPC authorization and status filtering.
-- ---------------------------------------------------------------------------
do $t9$
declare
  v_blocked boolean := false;
  v_count int;
begin
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000002', true);
  set local role authenticated;
  begin
    perform public.list_seller_products('f2000000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL: seller B listed seller A catalogue via RPC';
  end if;

  reset role;
  perform set_config('request.jwt.claims', '{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-000000000001', true);
  set local role authenticated;
  select count(*) into v_count from public.list_seller_products(
    'f2000000-0000-4000-8000-000000000001', null, 'hidden')
  where product_id = 'f4000000-0000-4000-8000-000000000004';
  if v_count <> 1 then
    raise exception 'FAIL: seller hidden-status filter missed hidden product';
  end if;

  raise notice 'PASS: seller catalogue RPC authorization';
end;
$t9$;
reset role;

-- ---------------------------------------------------------------------------
-- Test 10: Platform categories readable by anon (active only).
-- ---------------------------------------------------------------------------
do $t10$
declare
  v_count int;
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  select count(*) into v_count from public.platform_categories
  where id = 'f1000000-0000-4000-8000-000000000001';
  if v_count <> 1 then
    raise exception 'FAIL: anon cannot read active platform category';
  end if;
  raise notice 'PASS: platform category public read';
end;
$t10$;
reset role;

rollback;

-- Phase 4 catalogue foundation tests completed (transaction rolled back).
