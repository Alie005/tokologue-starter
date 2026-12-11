-- Phase 5 inventory concurrency tests (Tests A-D).
--
-- These tests REQUIRE genuinely concurrent sessions against the staging
-- database; they cannot be verified from a single sequential script.
-- Requires migrations through 202612110014_phase5_public_availability.sql.
--
-- PROCEDURE
--   1. Run SECTION 1 (seed) once. It COMMITs fixtures with fixed UUIDs so
--      every session can address the same inventory items.
--   2. Run the parallel commands for each test from separate psql shells
--      (commands are printed in SECTION 2 comments). Each command must use
--      its own connection/session.
--   3. Run SECTION 3 (verify) and compare against the expected results.
--   4. Run SECTION 4 (cleanup) to remove fixtures (temporarily disabling
--      the append-only trigger as the table owner).
--
-- Connection string placeholder: $STAGING_PSQL holds a psql invocation
-- against staging, for example:
--   psql "postgresql://postgres:<password>@db.koqokicttxpspgwsvutf.supabase.co:5432/postgres"

-- ==========================================================================
-- SECTION 1: seed (run once, commits)
-- ==========================================================================
begin;

insert into auth.users (id, email, aud, role) values
  ('11111111-1111-1111-1111-111111111111', 'p5-concurrency@tokologue-test.invalid', 'authenticated', 'authenticated')
on conflict (id) do nothing;

insert into public.shops (id, seller_account_id, name, slug, status)
select
  '22222222-2222-2222-2222-222222222222',
  account.id,
  'Phase5 Concurrency Shop',
  'phase5-concurrency-shop',
  'published'
from public.seller_accounts as account
where account.owner_profile_id = '11111111-1111-1111-1111-111111111111'
on conflict (id) do nothing;

insert into public.products (id, shop_id, title, price_minor, status) values
  ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'Concurrency Widget A', 1000, 'published'),
  ('44444444-4444-4444-4444-444444444444', '22222222-2222-2222-2222-222222222222', 'Concurrency Widget B', 1000, 'published'),
  ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', 'Concurrency Widget C', 1000, 'draft')
on conflict (id) do nothing;

insert into public.product_variants (id, product_id, name, attributes) values
  ('66666666-6666-6666-6666-666666666666', '55555555-5555-5555-5555-555555555555', 'Large', '{"Size": "Large"}'::jsonb)
on conflict (id) do nothing;

-- Test A item: product-level tracked at 10.
-- Test B item: product-level tracked at 100.
-- Test C product: no inventory item yet (created by the race itself).
insert into public.inventory_items
  (id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand)
values
  ('77777777-7777-7777-7777-777777777777', '22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333', null, true, 10),
  ('88888888-8888-8888-8888-888888888888', '22222222-2222-2222-2222-222222222222', '44444444-4444-4444-4444-444444444444', null, true, 100)
on conflict (id) do nothing;

commit;

-- ==========================================================================
-- SECTION 2: parallel commands (run from separate shells, concurrently)
-- ==========================================================================
-- TEST A (competing deductions of 3 from quantity 10; 6 attempts):
--   for i in 1 2 3 4 5 6; do
--     $STAGING_PSQL -c "select public.apply_inventory_deduction('77777777-7777-7777-7777-777777777777', 3, 'conc-a-' || $i)" &
--   done; wait
--   (use a distinct operation_ref per attempt; 'conc-a-1' .. 'conc-a-6')
--
-- TEST B (mixed adjustments on quantity 100; run all at once):
--   10 sessions: adjust +5 (reason 'conc-b-in') as the seeded seller
--   10 sessions: adjust -3 (reason 'conc-b-out') as the seeded seller
--   (adjust_inventory requires the seller JWT; run via SQL editor API or
--    psql with request.jwt.claims set for the seeded user in each session:
--    set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';
--    set local role authenticated;)
--
-- TEST C (exclusivity race on product 5555... with variant 6666...):
--   session 1: set_inventory_tracking(product C, null, true, 5, false)
--   session 2: set_inventory_tracking(product C, variant 6666..., true, 5, false)
--   (both as the seeded seller, launched simultaneously)
--
-- TEST D (restoration idempotency, after Test A):
--   Run twice concurrently (or sequentially) with the SAME operation_ref:
--   select public.apply_inventory_restoration('77777777-...', 2, 'conc-d-restore');
--   Exactly one may succeed; the duplicate must be rejected.
--
-- TEST E (duplicate operation reference race, after Test A):
--   Launch at least 4 sessions SIMULTANEOUSLY, all deducting 1 with the
--   SAME operation_ref 'conc-e-duplicate':
--     $STAGING_PSQL -c "select public.apply_inventory_deduction('77777777-7777-7777-7777-777777777777', 1, 'conc-e-duplicate')" &
--   Expected: exactly one succeeds; the rest are rejected with
--   'already deducted'. Final quantity decreases by exactly 1 and exactly
--   one 'order_deduction' event with that reference exists. The item row
--   lock plus the (event_kind, operation_ref) unique index make a double
--   success impossible.

-- ==========================================================================
-- SECTION 3: verify (run after each test; expected results in comments)
-- ==========================================================================
-- TEST A expected: quantity_on_hand = 1 (10 - 3*3), exactly 3
-- 'order_deduction' events for item 7777..., no negative quantity ever.
select quantity_on_hand as test_a_quantity,
       (select count(*) from public.inventory_events
         where inventory_item_id = '77777777-7777-7777-7777-777777777777'
           and event_kind = 'order_deduction') as test_a_deduction_events
from public.inventory_items
where id = '77777777-7777-7777-7777-777777777777';

-- TEST B expected: quantity = 100 + 10*5 - 10*3 = 120 IF all 20 succeed
-- (no rejection is expected here since stock is ample); events for item
-- 8888... increase by exactly the number of successful operations and the
-- running quantity_after chain is consistent with no lost updates.
select quantity_on_hand as test_b_quantity,
       (select count(*) from public.inventory_events
         where inventory_item_id = '88888888-8888-8888-8888-888888888888') as test_b_event_count
from public.inventory_items
where id = '88888888-8888-8888-8888-888888888888';

-- TEST C expected: exactly one inventory level exists for product 5555...:
-- either one product-level row (variant_id IS NULL) or one variant-level
-- row, never both.
select count(*) filter (where variant_id is null) as test_c_product_level_rows,
       count(*) filter (where variant_id is not null) as test_c_variant_level_rows
from public.inventory_items
where product_id = '55555555-5555-5555-5555-555555555555';

-- TEST D expected: after Test A quantity 1, exactly one restoration of 2
-- succeeds -> quantity 3 and exactly one 'stock_restoration' event with
-- operation_ref 'conc-d-restore'.
select quantity_on_hand as test_d_quantity,
       (select count(*) from public.inventory_events
         where inventory_item_id = '77777777-7777-7777-7777-777777777777'
           and event_kind = 'stock_restoration'
           and operation_ref = 'conc-d-restore') as test_d_restoration_events
from public.inventory_items
where id = '77777777-7777-7777-7777-777777777777';

-- TEST E expected: exactly 1 'order_deduction' event with operation_ref
-- 'conc-e-duplicate' regardless of attempt count; quantity reflects one
-- deduction of 1 from the post-Test-A/D value.
select (select count(*) from public.inventory_events
         where inventory_item_id = '77777777-7777-7777-7777-777777777777'
           and event_kind = 'order_deduction'
           and operation_ref = 'conc-e-duplicate') as test_e_duplicate_events,
       quantity_on_hand as test_e_quantity
from public.inventory_items
where id = '77777777-7777-7777-7777-777777777777';

-- ==========================================================================
-- SECTION 4: cleanup (run last; removes all fixtures)
-- ==========================================================================
-- begin;
-- alter table public.inventory_events disable trigger inventory_events_append_only;
-- delete from public.inventory_events where shop_id = '22222222-2222-2222-2222-222222222222';
-- alter table public.inventory_events enable trigger inventory_events_append_only;
-- delete from public.inventory_items where shop_id = '22222222-2222-2222-2222-222222222222';
-- delete from public.product_variants where product_id = '55555555-5555-5555-5555-555555555555';
-- delete from public.products where shop_id = '22222222-2222-2222-2222-222222222222';
-- delete from public.shops where id = '22222222-2222-2222-2222-222222222222';
-- delete from public.seller_accounts where owner_profile_id = '11111111-1111-1111-1111-111111111111';
-- delete from auth.users where id = '11111111-1111-1111-1111-111111111111';
-- commit;
