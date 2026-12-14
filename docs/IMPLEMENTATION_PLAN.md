# Tokologue Implementation Plan

**Approach:** Build in small, reviewable tasks. Complete and validate each phase before moving on.

## Phase 0 — Project foundation
- Verify repository and toolchain.
- Establish lint, typecheck and build.
- Confirm environment-variable handling.
- Establish GitHub repository and branch conventions.
- Confirm Kilo Code reads the project rules and documentation.

**Exit criteria:** clean install, app runs locally, checks pass, no secrets committed.

## Phase 1 — Database foundation — COMPLETE (staging + production)
- Set up Supabase project and local CLI workflow.
- Establish migration conventions.
- Define core seller/shop ownership model.
- Add baseline RLS strategy and test approach.

**Exit criteria:** reviewed initial migrations apply cleanly; cross-tenant access is blocked.

**Status:** Complete in both environments. Migrations applied in order:
`202612020001_phase1_identity_shops.sql`, `202612020002_phase1_grants.sql`,
`202612020003_phase1_restrict_privileges.sql`.
- Staging `tokologue-staging` (ref `koqokicttxpspgwsvutf`): applied; ACL verified; `supabase/tests/rls_phase1.sql` passed.
- Production `tokologue` (ref `vyogotwoetadlekygsvw`): applied; ACL verified; `supabase/tests/rls_phase1.sql` passed.

This closes the database foundation only; it is not a security audit or production launch readiness. See `docs/DATABASE.md` for the permission matrix and details.

## Phase 2 — Authentication and seller accounts
- Seller sign-up, sign-in and sign-out.
- Seller profile and account ownership.
- Protected seller routes.
- Session handling and error states.

**Exit criteria:** seller can securely access only their account workspace.

**Status (in progress):** T1 auth foundation, T2 profile-on-signup trigger (applied to staging), T3 auth UI, T4 routing + protected routes + GitHub Pages SPA fallback, and T5 seller-account ownership with **automatic** account creation (migrations `202612030002` unique owner + `202612030003` auto seller account + `202612030004` backfill of pre-existing profiles; TanStack Query hooks; recovery-only onboarding with persistent sign-out) are implemented. See `docs/ROUTING.md`.

## Phase 3 — Shop management
- Create and edit shops.
- Draft and publish workflow.
- Shop lifecycle states.
- Stable public shop URL/slug behaviour.
- Trial eligibility foundation.

**Exit criteria:** seller can manage multiple independent shops and publish intentionally.

**Status (Task 1 complete):** Security review corrections applied to Phase 3 migrations:
- `202612070001_shop_slug_management.sql`: slug collision constraint-name check added (Fix 6)
- `202612070002_shop_info_and_trial_foundation.sql`: 5 fixes applied
  - Trial activation RLS conflict fixed with SECURITY DEFINER + membership check (Fix 1)
  - INSERT/UPDATE publication paths both set published_at (Fix 2)
  - Admin states (suspended/deleted) restricted to owner (Fix 3)
  - social_links JSONB validated for allowed keys only (Fix 4)
  - Trial helper EXECUTE revoked from public/anon/authenticated (Fix 5)
- Tests updated: `shop_slug_management.sql` (Test 9), `shop_info_and_trial_foundation.sql` (Tests 13-19)
- All checks pass: typecheck ✓, lint ✓, test 44/44 ✓, build ✓
- Ready for staging migration apply and security review

**Status (Tasks 10–17 implementation):** Seller lifecycle controls, safe social
links, moderator workflows, and account-level trial status are implemented in
the repository. Frontend tests, typecheck, lint, and production build are
verified locally. Migration `202612100001_phase3_lifecycle_and_trial_status.sql`
and the integrated rollback-only SQL regression still require staging
application/execution; source inspection and mocked frontend tests are not
staging verification.

## Phase 4 — Product catalogue
- Product create/edit.
- Product images and storage policies.
- Categories, tags and variants.
- Product visibility, archive and delete behaviour.
- Public product and shop pages.

**Exit criteria:** seller manages a catalogue; only eligible public content is discoverable.

## Phase 5 — Inventory
- Tracked and untracked inventory modes.
- Manual stock adjustments.
- Inventory event history.
- Out-of-stock behaviour.
- Concurrency-safe stock operations.

**Exit criteria:** stock cannot be oversold through accepted orders or concurrent requests.

## Phase 6 — Customer discovery
- Central discovery directory.
- Global product search.
- Shop-specific catalogue and search.
- Product detail pages.
- Direct shareable URLs.
- Wishlist foundation.

**Exit criteria:** customers can find and browse public products without an account.

## Phase 7 — Cart, checkout and order creation
- Single-shop cart.
- Quantity and variant handling.
- Checkout revalidation.
- Customer name and WhatsApp number (validated/normalized; no OTP or SMS verification). WhatsApp contact is seller-initiated and manually sent; no WhatsApp Business API or automated sending.
- Fulfilment details and order notes (delivery/collection as configured by the shop; delivery fees are not configured — seller confirms any charge).
- Idempotent guest order submission.
- In-session confirmation only (order reference returned from submission). No tracking token, tracking page, or anonymous order-reference lookup in Phase 7.
- Checkout does not reserve or deduct inventory; deduction occurs on seller acceptance in Phase 8.

**Exit criteria:** guest can submit a valid order and receive an in-session confirmation with the order reference. No inventory is reserved or deducted at submission.

## Phase 8 — Order management — IMPLEMENTED (staging)
- Seller order list and filters (shop-scoped via `/workspace/shops/:shopId/orders`; `/workspace/orders` is the seller-wide view since the Phase 8/9 corrections, optional `?shop=` filter; status/fulfilment/search/date/page state in URL).
- Pending order review and detail with immutable item snapshots, customer/WhatsApp card (seller-initiated click-to-chat only), totals, and status history timeline.
- Accept/reject workflow; rejection requires a reason, acceptance is all-or-nothing.
- Atomic stock deduction on acceptance through Phase 5 inventory events (variant inventory if present, else product-level fallback; untracked items never block). Whole acceptance rolls back on any tracked shortage.
- Processing and fulfilment-specific transitions (`ready_for_collection` for collection, `out_for_delivery` for delivery), then `completed`.
- Cancellation requests are seller-recorded after customer contact (no public customer endpoint in Phase 8); seller approves (restores previously deducted stock exactly once, records return status) or rejects the request. Acceptance is blocked while `cancellation_requested`. Sellers may also cancel directly with a required reason.
- Append-only `order_status_history` (opening `system` row per order; update/delete blocked) written only by `SECURITY DEFINER` RPCs under shop-membership authorization with row locking. Direct `orders`/`order_items` writes are revoked from `anon`/`authenticated`; the seller UI uses RPCs only.
- Stored unique order references (`ORD-` + 16 uppercase hex chars) replace derived references.

**Exit criteria:** seller can manage an order end-to-end without inventory inconsistencies. Verified on staging: transactional suite, genuine parallel-session concurrency suite (exactly-one accept and exactly-one cancellation restore), Phase 3–7 regressions, and full frontend check. Customer receipt confirmation/issue reporting remains Phase 9.

## Phase 9 — Guest tracking — IMPLEMENTED (staging)
- Secure tracking endpoint/page (`/track/:token`, `get_tracking_order` RPC): the token (SHA-256 hashed at rest, 64 hex chars from two CSPRNG UUIDs ≈244 bits) is the only credential; invalid/revoked/guessed tokens return the same empty result and are rate-counted per hash.
- Safe order summary and status history from immutable snapshots (no internal ids, no WhatsApp number, no token hashes); works after catalogue edits.
- Token lifecycle: created transactionally with the order (`create_order` returns `tracking_token` once; replays return null), seller generate/reissue/revoke from the order page, at most one active token per order (partial unique index + order-row lock), reissue is fail-safe (rollback keeps the previous link).
- Customer receipt confirmation (ready/out-for-delivery → completed, idempotent), customer cancellation requests through the unchanged Phase 8 seller-approval workflow, and customer issue reports (`order_issue_reports`, categories, idempotent submission keys, 5/hour cap; seller-visible with reviewed/resolved handling).

**Exit criteria:** customer can track only the order associated with their private token. Verified on staging: transactional security suite, genuine parallel-session reissue/issue concurrency harness, Phase 3–8 regressions (incl. Phase 8 concurrency rerun), full frontend check, and preview smoke. No token expiry is implemented (no requirement establishes one); API `Cache-Control` headers are host-level configuration and are not claimed.

## Phase 8/9 corrections — IMPLEMENTED (staging, migration 202612140003)
- **A. Seller-wide Orders:** `/workspace/orders` is now a real seller-account-wide list (`list_seller_orders_all`/`get_seller_order_counts_all`, membership-resolved server-side, optional `?shop=` filter, forged shop ids denied `42501`), replacing the redirect to the current shop. Cards show shop name + customer WhatsApp; filters/pagination state persists in the URL. Shop-scoped list unchanged as in-shop shortcut; SellerLayout badge counts pending across all managed shops.
- **B. WhatsApp search:** list search normalizes the query via `normalize_whatsapp_number` (exact match on the stored number for `07...`/`01...`/`+254...`/`254...` forms) with digits-substring fallback for partials; product snapshot titles are also searchable. Numbers remain seller-only (never on public/tracking surfaces).
- **C. Acceptance consistency:** controlled SQL evidence proves failed acceptance is atomic (order stays `pending`, zero deduction, no accepted history; replenish-then-retry succeeds exactly once; re-acceptance refused). Classification: not a DB transaction defect; no DB change made for C (see Blueprint).
- **D. Cancel on behalf of customer:** distinct seller action (`Cancel on behalf of customer`, required reason) backed by `cancel_order` extended to `pending`; from `cancellation_requested` it resolves directly to one consistent Cancelled with a single seller history row and exactly-once restoration. Tracking-link request → approve/reject flow unchanged.
- **E. Security audit:** suite asserts anon/authenticated direct-access denial on order tables (`order_issue_reports` SELECT is RLS-scoped by `is_shop_member`, behaviorally verified cross-seller), order reference is not a credential, no raw token/hash/WhatsApp in public or seller payloads, cross-seller/issue-report isolation, and all Phase 8/9 + corrections RPCs are `SECURITY DEFINER` with pinned `search_path` and least-privilege grants (internal helpers revoked). All areas PASS on staging.
- **F. Shop-first discovery:** global product feed/tab removed from the frontend (`DiscoverPage` lists shops only; nav/cart/confirmation links repointed; legacy `?tab=products` lands on shop browsing). Direct product/shop URLs, in-shop browsing, checkout and tracking unchanged.

**Verification (staging):** `phase89_corrections.sql` passes; Phase 8 suite updated for the intentional pending-cancel contract and passes (`PHASE8_OK`); Phase 9 suite passes; Phase 8 + 9 genuine-concurrency scripts pass; Phase 3–7 regressions pass; `npm run check` passes (46 files / 294 tests, lint 0 errors, build OK); preview smoke returns 200 for `/`, `/discover`, `/workspace/orders`, shop orders, confirmation and tracking routes. Manual browser verification at mobile widths remains outstanding (not claimed). Phase 10 not started, per owner instruction to stop for review.

## Phase 10 — Subscriptions and business records
- Trial lifecycle.
- Shop subscription states.
- Billing provider boundary and verified webhooks.
- Expiry and reactivation behaviour.
- Standard and paid extended record retention.

**Exit criteria:** subscription state is reliable and never causes unintended data deletion.

## Phase 11 — Trust and administration
- Complaint submission.
- Evidence and seller response.
- Moderator workflow.
- Appeals.
- Admin roles and audit logs.
- Public trust summary rules.

**Exit criteria:** complaints and moderation are auditable, proportionate and privacy-aware.

## Phase 12 — Production readiness
- End-to-end regression.
- Security and RLS review.
- Performance and mobile review.
- Backup/restore test.
- Monitoring and error reporting.
- Production deployment and rollback plan.
- Privacy/legal review before public launch.

**Exit criteria:** critical journeys work reliably and operational safeguards are in place.

## Mandatory cross-phase tests

- Seller A cannot access Seller B's private records.
- Unpublished or unlisted content is excluded from global discovery.
- Customer cannot submit an order without a valid customer name and WhatsApp number (no OTP/SMS verification).
- Cart prices and availability are revalidated at checkout.
- Duplicate order submission does not create duplicate orders.
- Seller acceptance deducts stock once.
- Concurrent acceptances cannot oversell stock.
- Multi-item acceptance fails entirely if any tracked item is unavailable.
- Cancellation restores stock at most once.
- Historical order snapshots do not change after product edits.
- Guest tracking token cannot access another order (Phase 9).
- Expired subscription does not delete shop or order records.
- Webhook retries do not duplicate billing effects.
- Moderation and admin actions are audited.

## Kilo Code task protocol

For each task, Kilo Code must:
1. Read the relevant documentation and inspect existing code.
2. State the proposed implementation briefly.
3. Implement one coherent task.
4. Add/update tests.
5. Run relevant tests, lint, typecheck and build.
6. Report changed files, migrations, checks, limitations and next task.

Do not ask the agent to build an entire phase in one prompt. Break phases into small tasks with clear acceptance criteria.

## Initial milestone

The first milestone is repository readiness only. Do not begin authentication, database business tables or product features until the project foundation and repository workflow have been checked.
