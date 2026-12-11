-- Phase 5 inventory behavior, RLS, and append-only tests.
--
-- Run the whole script in one execution from the staging SQL Editor's
-- administrative connection. Test data is rolled back at the end. This
-- script contains no schema changes and no COMMIT. Genuine multi-session
-- concurrency tests live in phase5_inventory_concurrency.sql.
--
-- Requires migrations through 202612110014_phase5_public_availability.sql.

begin;

do $phase5_inventory$
declare
  v_user_a uuid := gen_random_uuid();
  v_user_b uuid := gen_random_uuid();
  v_account_a uuid := gen_random_uuid();
  v_account_b uuid := gen_random_uuid();
  v_shop_a uuid := gen_random_uuid();
  v_shop_b uuid := gen_random_uuid();
  v_slug_a text := 'phase5-shop-a-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  v_product_a uuid := gen_random_uuid();
  v_product_variant uuid := gen_random_uuid();
  v_product_b uuid := gen_random_uuid();
  v_variant_a uuid := gen_random_uuid();
  v_slug_token text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);

  v_item public.inventory_items;
  v_item_id uuid;
  v_count bigint;
  v_blocked boolean;
  v_qty integer;
  v_before integer;
  v_delta integer;
  v_after integer;
  v_kind text;
begin
  if current_user <> session_user then
    raise exception 'Run this script with the staging administrative connection, not under SET ROLE.';
  end if;

  -- Random auth identities invoke the normal Phase 2 signup trigger chain.
  insert into auth.users (id, email, aud, role)
  values
    (v_user_a, 'p5-' || v_slug_token || '-a@tokologue-test.invalid', 'authenticated', 'authenticated'),
    (v_user_b, 'p5-' || v_slug_token || '-b@tokologue-test.invalid', 'authenticated', 'authenticated');

  select id into v_account_a from public.seller_accounts where owner_profile_id = v_user_a;
  select id into v_account_b from public.seller_accounts where owner_profile_id = v_user_b;
  if v_account_a is null or v_account_b is null then
    raise exception 'Phase 2 did not create isolated seller accounts.';
  end if;

  insert into public.shops (id, seller_account_id, name, slug, status) values
    (v_shop_a, v_account_a, 'Phase5 Shop A', v_slug_a, 'published'),
    (v_shop_b, v_account_b, 'Phase5 Shop B', 'phase5-shop-b-' || v_slug_token, 'published');

  insert into public.products (id, shop_id, title, price_minor, status) values
    (v_product_a, v_shop_a, 'Tracked Widget', 1000, 'draft'),
    (v_product_variant, v_shop_a, 'Variant Widget', 2000, 'draft'),
    (v_product_b, v_shop_b, 'Other Seller Widget', 3000, 'draft');

  insert into public.product_variants (id, product_id, name, attributes) values
    (v_variant_a, v_product_variant, 'Large', '{"Size": "Large"}'::jsonb);

  --------------------------------------------------------------------------
  -- Seller A, as authenticated: tracking lifecycle and adjustments.
  --------------------------------------------------------------------------
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_a::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  set local role authenticated;

  -- Explicit untracked creation.
  v_item := public.set_inventory_tracking(v_product_a, null, false, null, false);
  if v_item.is_tracked or v_item.quantity_on_hand is not null then
    raise exception 'Expected explicit untracked item with NULL quantity.';
  end if;
  v_item_id := v_item.id;

  -- First-time untracked creation must NOT record a tracking_disabled event.
  select count(*) into v_count from public.inventory_events where inventory_item_id = v_item_id;
  if v_count <> 0 then
    raise exception 'Expected no events after first-time untracked creation, got %.', v_count;
  end if;
  if exists (
    select 1 from public.inventory_events
    where inventory_item_id = v_item_id and event_kind = 'tracking_disabled'
  ) then
    raise exception 'First-time untracked creation must not record tracking_disabled.';
  end if;

  -- Adjustment on untracked item must fail.
  begin
    perform public.adjust_inventory(v_item_id, 1, 'restock');
    raise exception 'Expected untracked adjustment to be rejected.';
  exception when others then
    if sqlerrm like 'This item is not tracked%' then null;
    else raise; end if;
  end;

  -- Enable tracking with initial quantity: tracking_enabled event, NULL before.
  v_item := public.set_inventory_tracking(v_product_a, null, true, 10, false);
  if not v_item.is_tracked or v_item.quantity_on_hand <> 10 then
    raise exception 'Expected tracked quantity 10 after enable.';
  end if;
  select event_kind, quantity_before, quantity_delta, quantity_after
    into v_kind, v_before, v_delta, v_after
  from public.inventory_events where inventory_item_id = v_item_id and event_kind = 'tracking_enabled';
  if v_kind is null or v_before is not null or v_delta is not null or v_after <> 10 then
    raise exception 'Expected tracking_enabled event NULL -> 10, got %/%/%/%.', v_kind, v_before, v_delta, v_after;
  end if;

  -- Manual increase and decrease with reason.
  v_item := public.adjust_inventory(v_item_id, 5, 'Delivery received');
  if v_item.quantity_on_hand <> 15 then raise exception 'Expected 15 after increase.'; end if;
  v_item := public.adjust_inventory(v_item_id, -15, 'Damaged stock');
  if v_item.quantity_on_hand <> 0 then raise exception 'Expected 0 after decrease to zero.'; end if;

  -- Negative result rejected; missing reason rejected; zero delta rejected.
  begin
    perform public.adjust_inventory(v_item_id, -1, 'too much');
    raise exception 'Expected negative stock rejection.';
  exception when others then
    if sqlerrm like 'Adjustment of % would make stock negative%' then null; else raise; end if;
  end;
  begin
    perform public.adjust_inventory(v_item_id, 1, '   ');
    raise exception 'Expected empty reason rejection.';
  exception when others then
    if sqlerrm like 'An adjustment reason is required%' then null; else raise; end if;
  end;
  begin
    perform public.adjust_inventory(v_item_id, 0, 'noop');
    raise exception 'Expected zero delta rejection.';
  exception when others then
    if sqlerrm like 'Adjustment quantity must be%' then null; else raise; end if;
  end;

  -- Over-maximum adjustment rejected (current 0 + 1000000000 is allowed only
  -- at exactly the bound; +1000000001 exceeds it) with no partial writes.
  begin
    perform public.adjust_inventory(v_item_id, 1000000001, 'too much stock');
    raise exception 'Expected over-maximum adjustment rejection.';
  exception when others then
    if sqlerrm like '%exceed the maximum stock quantity%' then null; else raise; end if;
  end;

  -- Integer-overflow boundary: max-int delta must reject cleanly via bigint
  -- arithmetic, never with a raw integer_overflow error.
  begin
    perform public.adjust_inventory(v_item_id, 2147483647, 'overflow attempt');
    raise exception 'Expected over-maximum rejection for max-int delta.';
  exception when others then
    if sqlerrm like '%exceed the maximum stock quantity%' then null; else raise; end if;
  end;

  select quantity_on_hand into v_qty from public.inventory_items where id = v_item_id;
  if v_qty <> 0 then
    raise exception 'Rejected over-maximum adjustments must not change quantity (got %).', v_qty;
  end if;

  -- Idempotent repeat while tracked: visibility update only, no reset, no event.
  select count(*) into v_count from public.inventory_events where inventory_item_id = v_item_id;
  v_item := public.set_inventory_tracking(v_product_a, null, true, 999, true);
  if v_item.quantity_on_hand <> 0 or not v_item.show_stock_to_customers then
    raise exception 'Repeat tracking call must not reset quantity; visibility must update.';
  end if;
  if (select count(*) from public.inventory_events where inventory_item_id = v_item_id) <> v_count then
    raise exception 'Repeat tracking call must not add an event.';
  end if;

  -- Direct quantity UPDATE bypass must fail (no grant).
  v_blocked := false;
  begin
    update public.inventory_items set quantity_on_hand = 42 where id = v_item_id;
    v_blocked := true;
  exception when insufficient_privilege then null;
  end;
  if v_blocked then raise exception 'Expected direct quantity UPDATE to be denied.'; end if;

  -- Direct event INSERT/UPDATE/DELETE must fail.
  v_blocked := false;
  begin
    insert into public.inventory_events (inventory_item_id, shop_id, product_id, event_kind, actor_kind, actor_profile_id)
    values (v_item_id, v_shop_a, v_product_a, 'manual_increase', 'seller', v_user_a);
    v_blocked := true;
  exception when insufficient_privilege then null;
  end;
  if v_blocked then raise exception 'Expected direct event INSERT to be denied.'; end if;

  v_blocked := false;
  begin
    update public.inventory_events set reason = 'tamper' where inventory_item_id = v_item_id;
    v_blocked := true;
  exception when others then
    if sqlerrm like 'permission denied%' or sqlerrm like 'Inventory events are append-only%' then null; else raise; end if;
  end;
  if v_blocked then raise exception 'Expected event UPDATE to be denied.'; end if;

  -- Internal primitives must not be executable by authenticated.
  v_blocked := false;
  begin
    perform public.apply_inventory_deduction(v_item_id, 1, 'op-x');
    v_blocked := true;
  exception when insufficient_privilege then null;
  end;
  if v_blocked then raise exception 'Expected deduction primitive to be denied for authenticated.'; end if;

  -- Disable tracking: quantity NULL, history preserved, event keeps previous qty.
  v_item := public.adjust_inventory(v_item_id, 7, 'Found in storage');
  v_item := public.set_inventory_tracking(v_product_a, null, false, null, false);
  if v_item.is_tracked or v_item.quantity_on_hand is not null then
    raise exception 'Expected disabled tracking with NULL quantity.';
  end if;
  select quantity_before, quantity_after into v_before, v_after
  from public.inventory_events where inventory_item_id = v_item_id and event_kind = 'tracking_disabled'
  order by created_at desc limit 1;
  if v_before <> 7 or v_after is not null then
    raise exception 'Expected tracking_disabled event 7 -> NULL, got % -> %.', v_before, v_after;
  end if;

  -- Variant-level tracking on the variant product.
  v_item := public.set_inventory_tracking(v_product_variant, v_variant_a, true, 3, true);
  if v_item.quantity_on_hand <> 3 or v_item.variant_id is distinct from v_variant_a then
    raise exception 'Expected variant-level tracked item quantity 3.';
  end if;
  select event_kind, quantity_after into v_kind, v_after
  from public.inventory_events where inventory_item_id = v_item.id;
  if v_kind <> 'initial_stock' or v_after <> 3 then
    raise exception 'Expected initial_stock event to 3.';
  end if;

  -- Product-level creation must now be rejected (exclusivity).
  begin
    perform public.set_inventory_tracking(v_product_variant, null, true, 5, false);
    raise exception 'Expected exclusivity rejection.';
  exception when others then
    if sqlerrm like 'This product already uses the other inventory tracking level%' then null; else raise; end if;
  end;

  -- Wrong-product variant rejected.
  begin
    perform public.set_inventory_tracking(v_product_a, v_variant_a, true, 1, false);
    raise exception 'Expected wrong-variant rejection.';
  exception when others then
    if sqlerrm like 'The variant does not belong%' or sqlerrm like 'already uses the other%' then null; else raise; end if;
  end;

  -- Re-enable product A tracking after disable: tracking_enabled NULL -> qty.
  v_item := public.set_inventory_tracking(v_product_a, null, true, 4, false);
  if v_item.quantity_on_hand <> 4 then raise exception 'Expected re-enabled quantity 4.'; end if;

  -- Seller A cannot touch Seller B inventory (B product has no item yet;
  -- creating one as A must fail membership, and B item invisible via RLS).
  begin
    perform public.set_inventory_tracking(v_product_b, null, true, 1, false);
    raise exception 'Expected cross-seller tracking rejection.';
  exception when others then
    if sqlerrm like 'You do not have permission%' then null; else raise; end if;
  end;

  reset role;

  --------------------------------------------------------------------------
  -- Seller B: cannot read Seller A inventory items or events.
  --------------------------------------------------------------------------
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user_b::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  set local role authenticated;

  select count(*) into v_count from public.inventory_items where shop_id = v_shop_a;
  if v_count <> 0 then raise exception 'Seller B must not see Seller A inventory items (saw %).', v_count; end if;
  select count(*) into v_count from public.inventory_events where shop_id = v_shop_a;
  if v_count <> 0 then raise exception 'Seller B must not see Seller A inventory events (saw %).', v_count; end if;

  reset role;

  --------------------------------------------------------------------------
  -- Internal primitives as owner: deduction, idempotency, restoration.
  --------------------------------------------------------------------------
  -- Operation references are mandatory: NULL, empty, and whitespace-only
  -- references are rejected before any stock logic, for tracked items...
  begin
    perform public.apply_inventory_deduction(v_item_id, 1, null);
    raise exception 'Expected NULL operation_ref rejection (deduction).';
  exception when others then
    if sqlerrm like 'An order operation reference is required%' then null; else raise; end if;
  end;
  begin
    perform public.apply_inventory_deduction(v_item_id, 1, '');
    raise exception 'Expected empty operation_ref rejection (deduction).';
  exception when others then
    if sqlerrm like 'An order operation reference is required%' then null; else raise; end if;
  end;
  begin
    perform public.apply_inventory_restoration(v_item_id, 1, '   ');
    raise exception 'Expected whitespace operation_ref rejection (restoration).';
  exception when others then
    if sqlerrm like 'An order operation reference is required%' then null; else raise; end if;
  end;

  -- ...and for untracked items (seeded directly as owner on product B):
  -- validation still fires, while a valid reference skips without an event.
  insert into public.inventory_items (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand)
  values (gen_random_uuid(), v_shop_b, v_product_b, null, false, null)
  returning id into v_item_id;

  begin
    perform public.apply_inventory_deduction(v_item_id, 1, '  ');
    raise exception 'Expected whitespace operation_ref rejection (deduction, untracked).';
  exception when others then
    if sqlerrm like 'An order operation reference is required%' then null; else raise; end if;
  end;
  begin
    perform public.apply_inventory_restoration(v_item_id, 1, null);
    raise exception 'Expected NULL operation_ref rejection (restoration, untracked).';
  exception when others then
    if sqlerrm like 'An order operation reference is required%' then null; else raise; end if;
  end;

  v_item := public.apply_inventory_deduction(v_item_id, 1, 'untracked-op-1');
  if v_item.is_tracked or v_item.quantity_on_hand is not null then
    raise exception 'Untracked deduction must skip without changing state.';
  end if;
  select count(*) into v_count from public.inventory_events where inventory_item_id = v_item_id;
  if v_count <> 0 then
    raise exception 'Untracked deduction must not create a quantity event.';
  end if;

  -- Restore the tracked item id for the remaining owner assertions.
  select id into v_item_id from public.inventory_items
  where product_id = v_product_a and variant_id is null;

  v_item := public.apply_inventory_deduction(v_item_id, 3, 'test-order-1');
  if v_item.quantity_on_hand <> 1 then raise exception 'Expected deduction to 1.'; end if;

  begin
    perform public.apply_inventory_deduction(v_item_id, 3, 'test-order-1');
    raise exception 'Expected duplicate deduction rejection.';
  exception when others then
    if sqlerrm like '%already deducted%' then null; else raise; end if;
  end;

  begin
    perform public.apply_inventory_deduction(v_item_id, 5, 'test-order-2');
    raise exception 'Expected insufficient stock rejection.';
  exception when others then
    if sqlerrm like 'Insufficient stock%' then null; else raise; end if;
  end;

  v_item := public.apply_inventory_restoration(v_item_id, 3, 'test-order-1-cancel');
  if v_item.quantity_on_hand <> 4 then raise exception 'Expected restoration to 4.'; end if;

  begin
    perform public.apply_inventory_restoration(v_item_id, 3, 'test-order-1-cancel');
    raise exception 'Expected duplicate restoration rejection.';
  exception when others then
    if sqlerrm like '%already restored%' then null; else raise; end if;
  end;

  -- Over-maximum restoration rejected without partial writes (current 4,
  -- restoring 1000000000 would exceed the bound by 4).
  select count(*) into v_count from public.inventory_events where inventory_item_id = v_item_id;
  begin
    perform public.apply_inventory_restoration(v_item_id, 1000000000, 'test-order-too-big');
    raise exception 'Expected over-maximum restoration rejection.';
  exception when others then
    if sqlerrm like '%exceed the maximum stock quantity%' then null; else raise; end if;
  end;
  begin
    perform public.apply_inventory_restoration(v_item_id, 2147483647, 'test-order-overflow');
    raise exception 'Expected over-maximum rejection for max-int restoration.';
  exception when others then
    if sqlerrm like '%exceed the maximum stock quantity%' then null; else raise; end if;
  end;
  select quantity_on_hand into v_qty from public.inventory_items where id = v_item_id;
  if v_qty <> 4 then
    raise exception 'Rejected restorations must not change quantity (got %).', v_qty;
  end if;
  if (select count(*) from public.inventory_events where inventory_item_id = v_item_id) <> v_count then
    raise exception 'Rejected restorations must not append events.';
  end if;

  -- Event snapshot consistency: an event whose shop snapshot disagrees with
  -- its inventory item must be rejected by the snapshot guard trigger even
  -- for a privileged caller.
  begin
    insert into public.inventory_events (
      inventory_item_id, shop_id, product_id, variant_id, event_kind,
      quantity_before, quantity_delta, quantity_after, reason,
      actor_kind, actor_profile_id, operation_ref
    ) values (
      v_item_id, v_shop_b, v_product_a, null, 'initial_stock',
      0, 5, 5, null, 'system', null, null
    );
    raise exception 'Expected snapshot mismatch rejection.';
  exception when others then
    if sqlerrm like 'Inventory event snapshot does not match%' then null; else raise; end if;
  end;

  -- Append-only trigger blocks owner-level UPDATE/DELETE of events too.
  v_blocked := false;
  begin
    delete from public.inventory_events where inventory_item_id = v_item_id;
    v_blocked := true;
  exception when others then
    if sqlerrm like 'Inventory events are append-only%' then null; else raise; end if;
  end;
  if v_blocked then raise exception 'Expected append-only DELETE block.'; end if;

  select quantity_on_hand into v_qty from public.inventory_items where id = v_item_id;
  if v_qty <> 4 then raise exception 'Final quantity must be 4, got %.', v_qty; end if;

  select count(*) into v_count from public.inventory_events where inventory_item_id = v_item_id;
  if v_count <> 8 then
    raise exception 'Expected 8 events (enable, +5, -15, +7, disable, re-enable, deduct, restore; first-time untracked creation records none) got %.', v_count;
  end if;

  --------------------------------------------------------------------------
  -- Public availability: published shop/product only, quantity privacy.
  --------------------------------------------------------------------------
  update public.products set status = 'published' where id in (v_product_a, v_product_variant);

  select count(*) into v_count
  from public.list_public_availability(v_slug_a) as avail
  where avail.product_id = v_product_a and avail.variant_id is null;
  if v_count <> 1 then raise exception 'Expected one public availability row for product A.'; end if;

  select is_available, quantity_on_hand into v_blocked, v_qty
  from public.list_public_availability(v_slug_a) as avail
  where avail.product_id = v_product_a;
  if not v_blocked then raise exception 'Expected product A available at quantity 4.'; end if;
  if v_qty is not null then
    raise exception 'Quantity must be hidden when show_stock_to_customers is false (got %).', v_qty;
  end if;

  select is_available, quantity_on_hand into v_blocked, v_qty
  from public.list_public_availability(v_slug_a) as avail
  where avail.variant_id = v_variant_a;
  if not v_blocked or v_qty <> 3 then
    raise exception 'Expected variant availability true with visible quantity 3, got %/%.', v_blocked, v_qty;
  end if;

  -- Unpublished product yields no row.
  update public.products set status = 'hidden' where id = v_product_a;
  select count(*) into v_count
  from public.list_public_availability(v_slug_a) as avail
  where avail.product_id = v_product_a;
  if v_count <> 0 then raise exception 'Hidden product must not appear in public availability.'; end if;

  raise notice 'Phase 5 inventory tests passed.';
end;
$phase5_inventory$;

rollback;
