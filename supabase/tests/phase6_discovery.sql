-- Phase 6 discovery and direct-link visibility tests.
--
-- Run the whole script in one execution from the staging administrative
-- connection. Test data is rolled back at the end. This script contains no
-- schema changes and no COMMIT.
--
-- Requires migrations through 202612110016_phase6_discovery.sql.

begin;

do $phase6_discovery$
declare
  v_user uuid := gen_random_uuid();
  v_account uuid;
  v_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_category uuid := gen_random_uuid();

  v_shop_pub uuid := gen_random_uuid();
  v_slug_pub text;
  v_shop_unlisted uuid := gen_random_uuid();
  v_slug_unlisted text;
  v_shop_closed uuid := gen_random_uuid();
  v_slug_closed text;
  v_shop_draft uuid := gen_random_uuid();
  v_slug_draft text;
  v_shop_suspended uuid := gen_random_uuid();
  v_slug_suspended text;

  v_p_visible uuid := gen_random_uuid();
  v_p_untracked uuid := gen_random_uuid();
  v_p_hiddenqty uuid := gen_random_uuid();
  v_p_variant uuid := gen_random_uuid();
  v_p_draft uuid := gen_random_uuid();
  v_p_hidden uuid := gen_random_uuid();
  v_p_archived uuid := gen_random_uuid();
  v_p_deleted uuid := gen_random_uuid();
  v_p_unlisted uuid := gen_random_uuid();
  v_p_unlisted_hidden uuid := gen_random_uuid();
  v_p_closed uuid := gen_random_uuid();
  v_p_draftshop uuid := gen_random_uuid();
  v_p_suspended uuid := gen_random_uuid();

  v_variant_active uuid := gen_random_uuid();
  v_variant_inactive uuid := gen_random_uuid();
  v_direct_variant_active uuid := gen_random_uuid();
  v_direct_variant_inactive uuid := gen_random_uuid();
  v_image uuid := gen_random_uuid();

  v_count bigint;
  v_total bigint;
  v_text text;
  v_bool boolean;
  v_qty integer;
  v_price bigint;
  v_first uuid;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  v_slug_pub := 'phase6-pub-' || v_token;
  v_slug_unlisted := 'phase6-unlisted-' || v_token;
  v_slug_closed := 'phase6-closed-' || v_token;
  v_slug_draft := 'phase6-draft-' || v_token;
  v_slug_suspended := 'phase6-suspended-' || v_token;

  -- Random auth identity invokes the normal Phase 2 signup trigger chain.
  insert into auth.users (id, email, aud, role)
  values (v_user, 'p6-' || v_token || '@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account from public.seller_accounts where owner_profile_id = v_user;
  if v_account is null then
    raise exception 'Phase 2 did not create the isolated seller account.';
  end if;

  insert into public.platform_categories (id, name, slug, sort_order, is_active)
  values (v_category, 'Phase6 Category ' || v_token, 'phase6-category-' || v_token, 0, true);

  insert into public.shops (id, seller_account_id, name, slug, status, description) values
    (v_shop_pub, v_account, 'Phase6 Published ' || v_token, v_slug_pub, 'published', 'Published discovery shop ' || v_token),
    (v_shop_unlisted, v_account, 'Phase6 Unlisted ' || v_token, v_slug_unlisted, 'unlisted', 'Direct-link only shop ' || v_token),
    (v_shop_closed, v_account, 'Phase6 Closed ' || v_token, v_slug_closed, 'temporarily_closed', 'Temporarily closed shop ' || v_token),
    (v_shop_draft, v_account, 'Phase6 Draft ' || v_token, v_slug_draft, 'draft', 'Draft shop ' || v_token),
    (v_shop_suspended, v_account, 'Phase6 Suspended ' || v_token, v_slug_suspended, 'suspended', 'Suspended shop ' || v_token);

  insert into public.products (id, shop_id, title, description, price_minor, platform_category_id, status) values
    (v_p_visible, v_shop_pub, 'Phase6 VisibleZero ' || v_token, 'Visible zero stock', 2000, v_category, 'draft'),
    (v_p_untracked, v_shop_pub, 'Phase6 Untracked ' || v_token, 'Untracked stock', 3000, v_category, 'draft'),
    (v_p_hiddenqty, v_shop_pub, 'Phase6 HiddenQty ' || v_token, 'Hidden quantity', 4000, null, 'draft'),
    (v_p_variant, v_shop_pub, 'Phase6 VariantZero ' || v_token, 'Variant level zero', 1000, null, 'draft'),
    (v_p_draft, v_shop_pub, 'Phase6 DraftProduct ' || v_token, null, 5000, null, 'draft'),
    (v_p_hidden, v_shop_pub, 'Phase6 HiddenProduct ' || v_token, null, 6000, null, 'draft'),
    (v_p_archived, v_shop_pub, 'Phase6 ArchivedProduct ' || v_token, null, 7000, null, 'draft'),
    (v_p_deleted, v_shop_pub, 'Phase6 DeletedProduct ' || v_token, null, 8000, null, 'draft'),
    (v_p_unlisted, v_shop_unlisted, 'Phase6 UnlistedProduct ' || v_token, null, 1100, null, 'draft'),
    (v_p_unlisted_hidden, v_shop_unlisted, 'Phase6 UnlistedHidden ' || v_token, null, 1200, null, 'draft'),
    (v_p_closed, v_shop_closed, 'Phase6 ClosedProduct ' || v_token, null, 1300, null, 'draft'),
    (v_p_draftshop, v_shop_draft, 'Phase6 DraftShopProduct ' || v_token, null, 1400, null, 'draft'),
    (v_p_suspended, v_shop_suspended, 'Phase6 SuspendedProduct ' || v_token, null, 1500, null, 'draft');

  update public.products set status = 'published'
  where id in (v_p_visible, v_p_untracked, v_p_hiddenqty, v_p_variant, v_p_hidden,
               v_p_unlisted, v_p_unlisted_hidden, v_p_closed, v_p_draftshop, v_p_suspended);
  update public.products set status = 'hidden' where id in (v_p_hidden, v_p_unlisted_hidden);
  update public.products set status = 'archived' where id = v_p_archived;
  update public.products set status = 'deleted' where id = v_p_deleted;

  insert into public.product_variants (id, product_id, name, sku, attributes, price_minor, currency, sort_order, is_active) values
    (v_variant_active, v_p_variant, 'Active Option', 'SKU-ACTIVE', '{"Size": "Large"}'::jsonb, 900, 'KES', 0, true),
    (v_variant_inactive, v_p_variant, 'Inactive Option', 'SKU-INACTIVE', '{"Size": "Small"}'::jsonb, 100, 'KES', 1, false),
    (v_direct_variant_active, v_p_unlisted, 'Direct Active', 'SKU-DIRECT-A', '{"Size": "Large"}'::jsonb, 500, 'KES', 0, true),
    (v_direct_variant_inactive, v_p_unlisted, 'Direct Inactive', 'SKU-DIRECT-I', '{"Size": "Small"}'::jsonb, 400, 'KES', 1, false);

  insert into public.product_images
    (id, product_id, storage_path, mime_type, size_bytes, width, height, sort_order, is_primary, status)
  values
    (v_image, v_p_unlisted,
     v_shop_unlisted::text || '/' || v_p_unlisted::text || '/' || v_image::text || '.jpg',
     'image/jpeg', 1024, 800, 600, 0, true, 'ready');

  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers) values
    (gen_random_uuid(), v_shop_pub, v_p_visible, null, true, 0, true),
    (gen_random_uuid(), v_shop_pub, v_p_untracked, null, false, null, false),
    (gen_random_uuid(), v_shop_pub, v_p_hiddenqty, null, true, 4, false),
    (gen_random_uuid(), v_shop_pub, v_p_variant, v_variant_active, true, 0, true),
    (gen_random_uuid(), v_shop_unlisted, v_p_unlisted, null, true, 2, false),
    (gen_random_uuid(), v_shop_closed, v_p_closed, null, true, 0, true);

  --------------------------------------------------------------------------
  -- Anonymous customer: direct-link shop and catalogue visibility.
  --------------------------------------------------------------------------
  set local role anon;

  select d.status into v_text from public.get_public_shop_by_slug(v_slug_pub) as d;
  if v_text is distinct from 'published' then raise exception 'Expected published shop lookup to return published.'; end if;

  select d.status into v_text from public.get_public_shop_by_slug(v_slug_unlisted) as d;
  if v_text is distinct from 'unlisted' then raise exception 'Expected unlisted shop to be reachable by direct link.'; end if;

  select d.status into v_text from public.get_public_shop_by_slug(v_slug_closed) as d;
  if v_text is distinct from 'temporarily_closed' then raise exception 'Expected temporarily closed shop to be reachable by direct link.'; end if;

  select count(*) into v_count from public.get_public_shop_by_slug(v_slug_draft) as d;
  if v_count <> 0 then raise exception 'Draft shop must not be publicly reachable.'; end if;

  select count(*) into v_count from public.get_public_shop_by_slug(v_slug_suspended) as d;
  if v_count <> 0 then raise exception 'Suspended shop must not be publicly reachable.'; end if;

  select count(*) into v_count
  from public.list_public_products(v_slug_unlisted, null, null, null, 'newest', 100, 0) as p
  where p.product_id = v_p_unlisted;
  if v_count <> 1 then raise exception 'Unlisted shop published product must appear via direct link.'; end if;

  select count(*) into v_count
  from public.list_public_products(v_slug_unlisted, null, null, null, 'newest', 100, 0) as p
  where p.product_id = v_p_unlisted_hidden;
  if v_count <> 0 then raise exception 'Hidden product must not appear in the unlisted shop catalogue.'; end if;

  select count(*) into v_count from public.get_public_product(v_slug_closed, v_p_closed) as p;
  if v_count <> 1 then raise exception 'Temporarily closed shop product must be visible by direct link.'; end if;

  select count(*) into v_count from public.get_public_product(v_slug_pub, v_p_hidden) as p;
  if v_count <> 0 then raise exception 'Hidden product must not be publicly visible.'; end if;

  select count(*) into v_count from public.get_public_product(v_slug_pub, v_p_deleted) as p;
  if v_count <> 0 then raise exception 'Deleted product must not be publicly visible.'; end if;

  select count(*) into v_count from public.get_public_product(v_slug_draft, v_p_draftshop) as p;
  if v_count <> 0 then raise exception 'Draft shop product must not be publicly visible.'; end if;

  select count(*) into v_count from public.get_public_product(v_slug_suspended, v_p_suspended) as p;
  if v_count <> 0 then raise exception 'Suspended shop product must not be publicly visible.'; end if;

  select count(*) into v_count from public.list_public_product_images(v_slug_unlisted, v_p_unlisted) as i;
  if v_count <> 1 then raise exception 'Expected one ready image for the unlisted shop product.'; end if;

  select count(*) into v_count
  from public.list_public_product_images(v_slug_draft, v_p_draftshop) as i;
  if v_count <> 0 then raise exception 'Draft shop product images must not be publicly visible.'; end if;

  select count(*) into v_count
  from public.list_public_product_variants(v_slug_unlisted, v_p_unlisted) as v
  where v.id = v_direct_variant_active;
  if v_count <> 1 then raise exception 'Active variant must be visible for the unlisted shop product.'; end if;

  select count(*) into v_count
  from public.list_public_product_variants(v_slug_unlisted, v_p_unlisted) as v
  where v.id = v_direct_variant_inactive;
  if v_count <> 0 then raise exception 'Inactive variant must not be publicly visible.'; end if;

  select a.is_available, a.quantity_on_hand into v_bool, v_qty
  from public.list_public_availability(v_slug_unlisted) as a
  where a.product_id = v_p_unlisted and a.variant_id is null;
  if not v_bool or v_qty is not null then
    raise exception 'Expected unlisted availability true with hidden quantity, got %/%.', v_bool, v_qty;
  end if;

  select a.is_available, a.quantity_on_hand into v_bool, v_qty
  from public.list_public_availability(v_slug_closed) as a
  where a.product_id = v_p_closed and a.variant_id is null;
  if v_bool or v_qty <> 0 then
    raise exception 'Expected closed-shop availability false with visible quantity 0, got %/%.', v_bool, v_qty;
  end if;

  --------------------------------------------------------------------------
  -- Anonymous customer: global discovery is published-only.
  --------------------------------------------------------------------------
  select count(*) into v_count
  from public.list_discovery_shops(v_token, 100, 0) as s
  where s.slug = v_slug_pub;
  if v_count <> 1 then raise exception 'Published shop must appear in discovery shops.'; end if;

  select count(*) into v_count
  from public.list_discovery_shops(v_token, 100, 0) as s
  where s.slug in (v_slug_unlisted, v_slug_closed, v_slug_draft, v_slug_suspended);
  if v_count <> 0 then raise exception 'Unlisted, closed, draft, and suspended shops must not appear in discovery.'; end if;

  select s.product_count, s.total_count into v_count, v_total
  from public.list_discovery_shops(v_token, 100, 0) as s
  where s.slug = v_slug_pub;
  if v_count <> 4 or v_total <> 1 then
    raise exception 'Expected published shop discovery product_count 4 and total 1, got %/%.', v_count, v_total;
  end if;

  select d.total_count into v_total
  from public.search_discovery_products(v_token, null, 'newest', 100, 0) as d
  limit 1;
  if v_total <> 4 then raise exception 'Expected discovery search total_count 4 for token, got %.', v_total; end if;

  select count(*) into v_count
  from public.search_discovery_products(v_token, null, 'newest', 100, 0) as d
  where d.product_id in (v_p_draft, v_p_hidden, v_p_archived, v_p_deleted, v_p_unlisted,
                         v_p_closed, v_p_draftshop, v_p_suspended);
  if v_count <> 0 then
    raise exception 'Discovery must exclude draft/hidden/archived/deleted products and non-published shops.';
  end if;

  -- Quantity privacy and out-of-stock semantics.
  select d.is_out_of_stock, d.quantity_on_hand into v_bool, v_qty
  from public.search_discovery_products(v_token, null, 'newest', 100, 0) as d
  where d.product_id = v_p_visible;
  if not v_bool or v_qty <> 0 then
    raise exception 'Expected visible zero-stock product out of stock with quantity 0, got %/%.', v_bool, v_qty;
  end if;

  select d.is_out_of_stock, d.quantity_on_hand into v_bool, v_qty
  from public.search_discovery_products(v_token, null, 'newest', 100, 0) as d
  where d.product_id = v_p_untracked;
  if v_bool or v_qty is not null then
    raise exception 'Untracked product must not be out of stock and must expose no quantity, got %/%.', v_bool, v_qty;
  end if;

  select d.is_out_of_stock, d.quantity_on_hand into v_bool, v_qty
  from public.search_discovery_products(v_token, null, 'newest', 100, 0) as d
  where d.product_id = v_p_hiddenqty;
  if v_bool or v_qty is not null then
    raise exception 'Hidden-quantity product must expose no quantity, got %.', v_qty;
  end if;

  select d.is_out_of_stock, d.quantity_on_hand, d.min_variant_price_minor, d.variant_count
  into v_bool, v_qty, v_price, v_count
  from public.search_discovery_products(v_token, null, 'newest', 100, 0) as d
  where d.product_id = v_p_variant;
  if not v_bool or v_qty is not null then
    raise exception 'Expected variant-level zero stock out of stock with no exact quantity, got %/%.', v_bool, v_qty;
  end if;
  if v_price <> 900 or v_count <> 1 then
    raise exception 'Expected discovery variant price 900 (active only) and count 1, got %/%.', v_price, v_count;
  end if;

  -- Category filter narrows to the two categorised published products.
  select d.total_count into v_total
  from public.search_discovery_products(v_token, v_category, 'newest', 100, 0) as d
  limit 1;
  if v_total <> 2 then raise exception 'Expected category-filtered discovery total 2, got %.', v_total; end if;

  -- Price ascending: the variant product (1000) is cheapest under the token.
  select d.product_id into v_first
  from public.search_discovery_products(v_token, null, 'price_asc', 100, 0) as d
  limit 1;
  if v_first is distinct from v_p_variant then
    raise exception 'Expected price_asc discovery to return the variant product first.';
  end if;

  -- Unsupported sort is rejected.
  begin
    perform public.search_discovery_products(v_token, null, 'bogus_sort', 100, 0);
    raise exception 'Expected unsupported discovery sort rejection.';
  exception when others then
    if sqlerrm like 'Unsupported discovery sort%' then null; else raise; end if;
  end;

  -- Anonymous callers get no direct table access to shop/product rows.
  begin
    select count(*) into v_count from public.shops as shop where shop.slug like 'phase6-%' || v_token || '%';
    if v_count > 0 then raise exception 'Anonymous must not read shop rows directly.'; end if;
  exception when insufficient_privilege then null;
  end;

  begin
    select count(*) into v_count from public.products as product
    where product.title like '%Phase6%' || v_token || '%';
    if v_count > 0 then raise exception 'Anonymous must not read product rows directly.'; end if;
  exception when insufficient_privilege then null;
  end;

  reset role;

  --------------------------------------------------------------------------
  -- Authenticated customers may also use discovery RPCs.
  --------------------------------------------------------------------------
  set local role authenticated;

  select count(*) into v_count
  from public.list_discovery_shops(v_token, 100, 0) as s
  where s.slug = v_slug_pub;
  if v_count <> 1 then raise exception 'Authenticated discovery shop lookup failed.'; end if;

  select count(*) into v_count
  from public.search_discovery_products(v_token, null, 'newest', 100, 0) as d
  where d.product_id = v_p_visible;
  if v_count <> 1 then raise exception 'Authenticated discovery product lookup failed.'; end if;

  reset role;

  --------------------------------------------------------------------------
  -- Gap-fix: expired shop remains viewable but is marked not order-accepting.
  -- (Account-level trial expiry; no shop lifecycle change.)
  --------------------------------------------------------------------------
  select d.is_expired into v_bool
  from public.get_public_shop_by_slug(v_slug_pub) as d;
  if v_bool then raise exception 'Published non-expired shop must not be marked expired.'; end if;

  select d.is_expired into v_bool
  from public.list_discovery_shops(v_token, 100, 0) as d
  where d.slug = v_slug_pub;
  if v_bool then raise exception 'Discovery shop must expose is_expired=false for active trial.'; end if;

  select d.shop_is_expired into v_bool
  from public.search_discovery_products(v_token, null, 'newest', 100, 0) as d
  where d.product_id = v_p_visible;
  if v_bool then raise exception 'Discovery product must expose shop_is_expired=false for active trial.'; end if;

  update public.seller_accounts
  set trial_started_at = pg_catalog.now() - interval '40 days',
      trial_ends_at = pg_catalog.now() - interval '1 day'
  where id = v_account;

  select d.is_expired into v_bool from public.get_public_shop_by_slug(v_slug_pub) as d;
  if not v_bool then raise exception 'Expired-trial shop must be marked expired on direct lookup.'; end if;
  select count(*) into v_count from public.get_public_product(v_slug_pub, v_p_visible) as p;
  if v_count <> 1 then raise exception 'Expired shop product must remain viewable by direct link.'; end if;
  select d.is_expired into v_bool
  from public.list_discovery_shops(v_token, 100, 0) as d where d.slug = v_slug_pub;
  if not v_bool then raise exception 'Expired published shop must remain in discovery but marked expired.'; end if;
  select d.shop_is_expired into v_bool
  from public.search_discovery_products(v_token, null, 'newest', 100, 0) as d
  where d.product_id = v_p_visible;
  if not v_bool then raise exception 'Expired shop product in discovery must be marked expired.'; end if;

  -- Storage policy alignment: direct-link-eligible shop image path is public,
  -- draft/suspended/deleted shop paths are not.
  if not public.is_public_product_image_path(v_shop_unlisted::text || '/' || v_p_unlisted::text || '/' || v_image::text || '.jpg') then
    raise exception 'Ready image for published product in unlisted shop must be publicly readable.';
  end if;
  if public.is_public_product_image_path(v_shop_draft::text || '/' || v_p_draftshop::text || '/00000000-0000-0000-0000-000000000000.jpg') then
    raise exception 'Draft-shop image path must not be publicly readable.';
  end if;

  reset role;

  raise notice 'Phase 6 discovery tests passed.';
end;
$phase6_discovery$;

rollback;
