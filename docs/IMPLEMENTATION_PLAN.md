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

## Phase 8/9 remediation — IMPLEMENTED (staging, migrations 202612140004 + 202612140005)
- **A. Tracking eligibility:** verified correct server-side (receipt only ready/out-for-delivery, idempotent when completed; cancellation requests only pending/accepted/processing; issue reports any stage, deduped, no status/stock effect). UI copy clarified so issue reporting is not confused with receipt confirmation; full status×action RPC matrix in `phase89_remediation.sql`.
- **B. Issue reports for sellers:** root cause was discoverability — the section only rendered when reports existed, with no seller note capture. Section is now always visible on the order page (empty state), shows category/description/date/status, and supports reviewed/resolved with an optional seller note (≤500, customer-visible). SQL suite proves detail-payload content, note flow to the tracking view, and cross-seller denial.
- **C. Cancellation controls:** removed the duplicate direct-cancel action from the `cancellation_requested` state (Approve request is the single direct resolution); clarified labels/descriptions for record-request (pauses only), approve, and reject-request (returns to previous status, no restoration).
- **D. Phone search:** added leading-zero-stripped digit matching so formatted and partial local searches (`0712`, `0712 34`, `712-345`) find `+254...` numbers in both list RPCs; regression variants covered in SQL.
- **E. Discovery navigation:** customer header entry relabelled `Discover shops` (desktop + mobile), still shop-first `/discover`, legacy tab links land on shop browsing.
- **F. Product URLs:** routes/helpers already existed; the defect was missing share controls on the product page. Added stable product-URL display + Copy/native Share (mirroring the shop page), with direct-load/refresh smoke and component tests.
- **G. Privacy/internal IDs:** removed internal row ids from `get_tracking_order` payload entries and internal `shop_id` from public product RPCs (forward migrations; product/category/shop/order references remain as documented public route/filter identifiers). No service-role material in client bundle.
- **H. Acceptance failure:** frontend is non-optimistic and refetches order detail on mutation error (unchanged); new regression test simulates an insufficient-stock acceptance failure and verifies the dialog error, refetch, and that the page remains Pending with Accept still available. Server guards prevent duplicate/stale acceptance.

**Verification (staging):** `phase89_remediation.sql` passes; Phase 3–9 + corrections suites pass; Phase 8/9 concurrency scripts pass; `npm run check` passes (46 files / 298 tests, lint 0 errors, build OK); preview smoke 200s include product-detail and discovery routes. `phase5_inventory_concurrency.sql` NOT RUN — it requires parallel `psql` sessions with a direct connection string, which this CLI-only environment cannot provide (the script itself states it cannot be verified from a single sequential session). Manual browser checks at mobile widths remain outstanding (not claimed). Phase 10 not started.

## Phase 10 — Subscriptions and business records — IMPLEMENTED (staging, migrations 202612150001–202612150009)
Owner spec implemented on staging only (project `tokologue-staging`, ref `koqokicttxpspgwsvutf`; production untouched, no commit/push/deploy).

- **Trial:** one-time 28-day trial starting only when the first shop is published, covering only that shop (`seller_accounts.trial_ends_at` + `trial_shop_id`). Accounts already started under the earlier shared 30-day rule keep grandfathered coverage until original end (no retroactive lockout).
- **Pricing (SQL integer minor units):** KES 250/shop/month; individual = 1 shop; bundles in multiples of 5 shops, capacity 5–500; 6mo −15%, 12mo −25%, no stacking; calendar-month periods (`start + interval 'N months'`); prorated mid-period additions/upgrades; downgrades effective at period end. (Extended-retention pricing was superseded by the Phase 10 refinement below; flat KES 250 and exact-tier bundles were superseded by status-based rates and partial tiers in the billing corrections below.)
- **Core schema** (`202612150001`): `subscription_bundles`, `bundle_shops` (unique `shop_id`), `shop_subscriptions` (unique `shop_id`), `retention_entitlements`, `payment_attempts` (30-min expiry, unique checkout-request/receipt), `payment_provider_events` (unique provider+event dedupe), append-only `subscription_audit_events`, `exceptional_admin_actions`, `seller_notifications` (partial-unique dedupe), PII-free `monthly_sales_aggregates`, `snapshot_jobs` (unique account/shop/frequency/period), private `sales-exports` bucket; full RLS; helpers `shop_is_covered`/`shop_coverage_state`; RPCs `quote_subscription`, `create_subscription_payment`, service-only idempotent `apply_verified_payment`, `record_payment_provider_event`, `fail_payment_attempt`, `refresh_monthly_sales_aggregates`, `create_due_snapshot_jobs`, `record_snapshot_artifact`, `record_snapshot_delivery_attempt`, `purge_eligible_records` (purge only after a non-empty artifact is recorded; delivery outcomes do not block — see refinement below; never retention/in-flight records), `run_subscription_lifecycle`, billing/sales RPCs (`get_billing_shops`, `get_sales_summary`, `list_sales_ledger`, `export_sales_ledger_csv`), moderator-only `admin_subscription_correction` (reason required); `pg_cron` jobs `tokologue-subscription-lifecycle` (`*/15 * * * *`) and `tokologue-records-housekeeping` (`5 0 * * *`).
- **Gates** (`202612150002` + fixes `150004`–`150006`, `150009`): publication guard trigger (only the database owner bypasses), regenerated `create_order` and public catalogue/discovery RPCs gated on `shop_is_covered`; expired-shop customer copy exactly: `This shop is temporarily unavailable and cannot accept orders.`
- **Forward fixes:** `150003` quote aggregate (no `min(uuid)`), `150007` monthly aggregates double-count, `150008` sales-summary bigint casts.
- **Edge Functions** (deployed to staging): `_shared/daraja.ts`, `_shared/http.ts`, `mpesa-stk-push` (JWT-verified; 503 "M-Pesa billing is not configured yet." when unconfigured; whole-KES amounts), `mpesa-callback` (public, deduped provider events, **activates only after STK Query API verification** — callbacks carry no signature; acks `{Result:{ResultCode:0}}`), `mpesa-reconcile` (cron/service auth), `subscription-lifecycle` (lifecycle + optional Resend email pass), `sales-snapshots` (CSV generation to private bucket + 60s signed download URLs). Daraja STL: `TransactionType=CustomerBuyGoodsOnline`, `PartyB` = Till, `BusinessShortCode` = store shortcode. **No live credentials set** — `MPESA_*`/`CRON_SECRET`/`RESEND_*` are placeholders in `.env.example` only; live payment is unproven.
- **Notifications:** in-app `seller_notifications` (dedupe-unique); email attempted via Resend REST only when env keys exist, otherwise recorded failed/not-configured and purge stays blocked honestly.
- **Frontend:** `src/features/subscriptions/` (`billing.ts`, `useSubscriptions.ts` polling 4s, `useSales.ts`, `BillingPage.tsx` at `/workspace/billing`, `SalesPage.tsx` at `/workspace/sales` with filters, summary, ledger paging size 25, CSV export `tokologue-sales-export.csv`); routes/nav/title/mobile layout in `App.tsx`/`SellerLayout.tsx`; exact expired copy in `PublicShopPage.tsx`; 28-day copy updates across trial surfaces.
- **Retention/purge:** record classes — (1) operational data purged only after a snapshot artifact is recorded, (2) billing/audit records retained indefinitely, (3) monthly aggregates retained. Standard shops monthly snapshots; extended-retention shops weekly snapshots.

**Verification (staging):** `phase10_subscriptions.sql` passes (quotes/discounts, attempt lifecycle, wrong-amount and unprivileged-apply refusal, uncovered-order refusal, idempotent apply + provider-event dedupe, bundle capacity/upgrade/downgrade/renewal, grace→expired lifecycle, moderator correction with reason, append-only audit, retention, notifications, sales/CSV + cross-account refusal, snapshot purge gating, 28-day trial). Regressions pass: `rls_phase1`, `shop_slug_management`, `phase3_integrated_regression`, `phase4_catalogue_foundation`, `phase5_inventory`, `phase6_discovery`, `phase7_orders_and_checkout`, `phase8_order_management`, `phase9_tracking`, `phase89_corrections`, `phase89_remediation`, `private_lifecycle_audit_hardening`. `npm run check` passes (46 files / 298 tests, lint 0 errors, build OK); Phase 8/9 genuine-concurrency scripts re-run after the Phase 10 `create_order` regeneration and pass (`PHASE8_CONCURRENCY_OK`, `PHASE9_CONCURRENCY_OK`). `phase5_inventory_concurrency.sql` NOT RUN — requires parallel `psql` sessions unavailable in this CLI-only environment (same limitation as Phase 8/9 note). Manual desktop/mobile browser verification outstanding (not claimed).

**Stale pre-existing suites (not Phase-10-caused, recorded 2026-12-15):** `shop_publication.sql` and `public_published_shop_lookup.sql` fail at fixtures inserting `deleted` shops without `deleted_at` against the Phase 3 guard (`202612100001`); `shop_info_and_trial_foundation.sql` fails Test 6's seller-suspend expectation (line 238). These predate Phase 10 and were left unmodified; they need a separate fixture-refresh task.

**Pending owner configuration/confirmation:** Daraja Till shortcode + credentials + callback URL; `CRON_SECRET`; email provider choice + Resend keys; any production action.

**Phase 10 refinement (2026-12-16, migrations `202612160001`–`202612160003`, staging only):**
- **Billing page** is billing-only: two minimal scorecards (Shops accepting orders `X out of Y` from published **or unlisted** + trial/active/grace coverage — `countShopsAcceptingOrders`; Next renewal = days to earliest future `coverage_end` across individual and bundle shops, neutral "No upcoming renewal" when none — `nextRenewalInfo`). Removed: Shop Plans section (per-shop status/actions kept under "Your subscriptions"), Sales Snapshot section, Sales Report button, in-page notification feed, and (billing corrections below) the former Billing cycle card.
- **Notifications page** (`/workspace/notifications`): seller-wide feed via `get_seller_notification_feed` over the existing `seller_notifications` store (now with `shop_id`/`order_id`/`resolved_at` context). Order insert/status triggers enqueue `pending_order`/`cancellation_request` and resolve them when the order leaves that state; issue-report triggers do the same for `issue_report`; billing alerts (grace/expired/trial-expiring/downgrade-blocked) resolve dynamically in the feed when coverage is active again; informational kinds (payment confirmed, snapshot ready, downgrade applied) resolve when read. Read-but-unresolved items stay Active. Pending Orders nav shows the authoritative pending-order count (existing counts hook); Notifications nav shows an active indicator dot. No customer contact data in notification bodies.
- **Retention repricing (owner-approved, supersedes the KES 250 assumption):** standard 1-month cleaning free; each additional month KES 50/shop/month — `charge = (months − 1) × 5000` minor units, durations 1–12 months per shop (`retention_months_charge_minor`). Retention selections ride along in the same payment attempt as the subscription (`create_subscription_payment` gains `p_retention_selections`; `quote_purchase` returns the full breakdown; `apply_verified_payment` applies entitlements only after verified payment; 1-month selections create no entitlement row). Standalone retention kinds repriced; a free-only standalone purchase is refused with guidance. `get_retention_overview` feeds the Sales-page cleaning table (due date = 1st of next month).
- **Snapshot/purge policy:** empty periods are skipped (`skipped_no_records`, no artifact, no purge); once a valid artifact is stored in the seller workspace with an in-app notification, purge proceeds regardless of email/download outcome (email still attempted with one retry pass in the `sales-snapshots` worker; attempts recorded). Billing/audit records and PII-free aggregates still never purged.
- **Purchase flow** (`PurchaseFlow.tsx`): greeting choice (Step by step / One-page form) converging on one editable final preview with server-quoted breakdown (subscription, discount, extended retention, total) and a single `Preview and pay` M-Pesa STK Push. Guided steps: plan type → shops → bundle tier (auto multiples of 5 to 500; partial tiers superseded this exact-capacity rule by the billing corrections below) → duration → per-shop retention (Skip available; Skip-to-preview once required config is valid). One-page exposes identical sections/rules.
- **Navigation:** desktop sidebar gains Sales + Notifications; mobile bottom tabs are Shops / Orders (pending badge) / Billing / Sales / Notifications / More (Home via header logo). `Pending Orders` label in the sidebar.
- **Verification:** `phase10_refinement.sql` passes; `phase10_subscriptions.sql` updated for repricing/purge guard and passes; regressions `phase7_orders_and_checkout`, `phase8_order_management`, `phase9_tracking`, `phase89_remediation`, `phase3_integrated_regression` pass EXIT:0; `npm run check` passes (49 files / 319 tests, lint 0 errors, build OK). `sales-snapshots` Edge Function redeployed. No browser automation available in this environment — visual desktop/mobile verification NOT performed (component tests cover structure/interaction).

**Phase 10 billing corrections (2026-12-16, migrations `202612170001`–`202612170003`, staging only):**
- **Status-based pricing:** Published KES 250/shop/month, Unlisted KES 300/shop/month via server-side `shop_monthly_rate_minor` (actual shop status; never client-supplied). Quotes return `published_count`/`unlisted_count`/`unused_slots`/`selected_monthly_minor`. Status changes reprice prospectively only; verified historical payment amounts never change.
- **Partial bundle tiers:** capacity `ceil(selected/5) × 5` (max 500, derived server-side); monthly base = sum of selected shops' status rates + unused slots × KES 250, then duration/discount. Examples: 3 Published = KES 1,250/mo (Tier 1); 3 Published + 1 Unlisted = KES 1,300/mo; 5 Published + 1 Unlisted = KES 2,550/mo (Tier 2). Renewals reprice by current statuses; upgrades charge added shops' rates + new tier's unused slots, prorated. No-overlap and bundle/member integrity preserved.
- **Shop dropdown** (`ShopSelectDropdown.tsx`): searchable multi-select replacing the growing checklist — name search, 5 shops per page with Previous/Next + `Page X of Y`, select-all-eligible across all filtered pages (cap 500), deselect-all, selected count + names, per-shop ineligibility reasons, duplicate prevention; selections preserved across search/pages/steps/path switching (state stays in `PurchaseFlow`).
- **Guided flow:** one actual step at a time (arrangement → shops → tier → duration → retention → preview) with `Previous`/`Next`, `Step X of Y` progress, validation gating Next on the shops step, skippable optional retention step, and an editable final preview driven by the server quote. Section title remains `Buy or renew with M-Pesa`.
- **Billing page:** Billing cycle scorecard removed (two scorecards remain, always visible). "Your subscriptions" is a proper table (`Shop name | Plan duration | Date paid | Next paying date | Status`, last-paid from `get_billing_shops.last_paid_at`, status = actual publication state via `shopStatusLabel`), 5 shops per page with Previous/Next; bundle rows labelled "Bundle plan" with no implied individual charge, and Renew/Add-plan/cancel actions stay in the Shop name cell. Both "Your subscriptions" (expanded by default) and "Buy or renew with M-Pesa" (collapsed by default; auto-expands when a Renew/Add-plan action opens the flow) are collapsible via heading buttons (`aria-expanded`/`aria-controls`); collapsing never unmounts the purchase flow, so selections and payment feedback are preserved.
- **Verification (staging):** `phase10_billing_corrections.sql` passes (rates, mixed-tier quotes 125000/130000/255000, server tier derivation, 6mo discount, purchase apply at Tier 1 with 3 members, `last_paid_at`, prospective repricing 125000→130000 on renewal with history unchanged); `phase10_subscriptions.sql` passes (upgrade bound updated for unused-slot pricing: (0,637500]); `phase10_refinement.sql` passes; regressions `phase7_orders_and_checkout`, `phase8_order_management`, `phase9_tracking` pass EXIT:0; `phase8_concurrency.ps1`/`phase9_concurrency.ps1` pass (`PHASE8_CONCURRENCY_OK`/`PHASE9_CONCURRENCY_OK`); `npm run check` passes (49 files / 329 tests, lint 0 errors, build OK). Visual browser verification NOT performed (no browser tooling in this environment) — automated/component evidence only.

**Exit criteria:** subscription state is reliable and never causes unintended data deletion — met on staging subject to the pending items above; live M-Pesa payment remains unproven until credentials are configured.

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
