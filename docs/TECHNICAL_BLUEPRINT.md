# Tokologue Technical Blueprint

**Status:** Initial architecture baseline for implementation.

## 1. Approved stack

- Frontend: React, TypeScript and Vite.
- UI: Tailwind CSS; shadcn/ui-compatible component approach.
- Backend: Supabase PostgreSQL, Auth, Storage and Edge Functions.
- Server state: TanStack Query.
- Hosting: Cloudflare Pages (frontend).
- Source control: GitHub.

Use a modular monolith. Do not introduce microservices.

### Hosting status (current vs. planned)

The original production architecture proposal above designates **Cloudflare Pages** as the frontend host. That decision is **not** replaced. The current state is:

- **Current development preview host: GitHub Pages.** The repository deploys a static build to GitHub Pages via `.github/workflows/main.yml` (push to `main`). The Vite `base` is derived from the repository name so assets resolve under `/tokologue-starter/`.
- **Planned production host: Cloudflare Pages**, subject to a future explicit decision. The GitHub Pages deployment is a development/preview convenience and does not finalize the production hosting choice.
- **SPA fallback:** the current app is a single static route, so no fallback is required yet. **Before any client-side routing is introduced** (e.g. protected seller routes, public product pages, guest tracking), GitHub Pages SPA fallback handling (a `404.html` copy of `index.html`) must be added, or the app must move to a host with native SPA rewrites. This must be resolved before Phase 2 introduces routes.

## 2. Architecture principles

- PostgreSQL is the source of truth.
- Business-critical rules are enforced on the server/database.
- RLS protects seller-owned data.
- Public access is restricted to explicitly public catalogue data.
- Guest tracking uses secure server-side access, not public order-table reads.
- Database changes are version-controlled migrations.
- Critical multi-step operations are transactional and idempotent.
- Historical records and event histories are preserved.

## 3. Frontend structure

Organize by feature:
- `src/features/auth`
- `src/features/shops`
- `src/features/products`
- `src/features/inventory`
- `src/features/discovery`
- `src/features/cart`
- `src/features/checkout`
- `src/features/orders`
- `src/features/tracking`
- `src/features/wishlists`
- `src/features/subscriptions`
- `src/features/complaints`
- `src/features/admin`

Shared UI belongs in `src/components/`; integrations and utilities in `src/lib/`.

## 4. Backend responsibilities

Supabase responsibilities:
- PostgreSQL: authoritative business data and transactional operations.
- Auth: seller authentication.
- Storage: product images and approved evidence uploads.
- Edge Functions: subscription webhooks and sensitive workflows where appropriate. No OTP orchestration. Guest tracking is implemented as database RPCs (no Edge Function): token generation, hashing, resolution and lifecycle all run inside PostgreSQL transactions.

Never expose a service-role key in frontend code.

## 5. Logical data domains

Expected domains/entities include:
- Seller identity and accounts.
- Shops and shop social links.
- Trials, subscriptions and billing events.
- Categories, products, images and variants.
- Inventory items and inventory events.
- Orders, order items, status events and cancellation requests.
- Guest tracking tokens (Phase 9).
- Wishlist entries.
- Complaints, evidence, events and appeals.
- Moderation actions and audit events.

Define the final schema incrementally in migrations. Do not create every table in one unreviewed migration.

## 6. Multi-tenancy and authorization

- A seller account can own multiple shops.
- Every shop-owned record must have a clear ownership path.
- RLS policies must prevent cross-seller access.
- Public reads expose only published, customer-safe shop/product information.
- Admin access must use explicit roles and least privilege.
- Guest tracking tokens are bearer credentials validated server-side: `resolve_tracking_token` hashes the presented token (SHA-256, built-in) and matches it against `order_tracking_tokens.token_hash`; the public RPCs then return only the associated order's safe tracking view (Phase 9; no anonymous order-reference lookup, no table grants to anon).

## 7. Critical workflows

### Order submission
1. Validate customer name and WhatsApp number (normalized; no OTP/SMS verification; seller-initiated manual WhatsApp only, no WhatsApp Business API/auto-send).
2. Validate shop can accept orders.
3. Revalidate products, variants, prices and availability.
4. Create immutable order and item snapshots. Do not reserve or deduct inventory at submission; deduction occurs on seller acceptance (Phase 8).
5. Return the order reference for in-session confirmation, plus the raw tracking token exactly once (`tracking_token`) since Phase 9; the database stores only its SHA-256 hash and idempotent replays return a null token. No anonymous order-reference lookup exists.

### Order acceptance (Phase 8 — implemented)
1. Verify seller shop membership (`is_shop_member`) and order state; lock the order row (`SECURITY DEFINER` RPCs only — direct `anon`/`authenticated` writes on `orders`/`order_items` are revoked; seller UI never writes tables directly).
2. Aggregate tracked inventory per item (variant-level inventory row if present, otherwise product-level fallback; untracked/absent inventory never blocks).
3. Atomically deduct all required stock via Phase 5 `apply_inventory_deduction`; any shortage rolls back the whole acceptance and returns structured product/variant/requested/available detail.
4. Transition order to Accepted and append an `order_status_history` row (append-only; update/delete blocked) in the same transaction.
5. Retries/concurrency cannot deduct twice: row locking plus state guard make exactly one acceptance win.
6. Order references are stored at creation (`ORD-` + 16 uppercase hex chars, unique), never derived from UUIDs.

### Cancellation (Phase 8 — implemented)
1. Seller may cancel an accepted order (required reason), or record a customer cancellation request (`cancellation_requested`, remembering the pre-request status) and later approve or reject it. Acceptance is blocked while a request is pending. No public customer cancellation endpoint exists in Phase 8 (Phase 9).
2. Enforce order-state rules server-side per RPC (`accept_order`, `reject_order`, `transition_order_status`, `request_order_cancellation`, `reject_order_cancellation`, `approve_order_cancellation`, `cancel_order`, plus member-only `list_seller_orders`, `get_seller_order_counts`, `get_seller_order_detail`).
3. Record cancellation decision and reason in append-only history.
4. Restore eligible stock through `apply_inventory_restoration`, only for quantities previously deducted, exactly once.
5. Fulfilment transitions are fulfilment-specific: `ready_for_collection` only for collection orders, `out_for_delivery` only for delivery orders; `completed` is terminal (seller-marked; customer confirmation/issue reporting is Phase 9).

### Guest tracking (Phase 9 — implemented)
1. Tokens are 64 lowercase hex chars from two `gen_random_uuid()` values (~244 bits of CSPRNG entropy, no identifiers embedded). Only `encode(sha256(token),'hex')` is stored (`order_tracking_tokens`); a fast digest is correct here because the token is a high-entropy random value, not a human password, and no external pepper/secret is required. Raw tokens are returned once by `create_order`/`issue_order_tracking_token`/`reissue_order_tracking_token` and never stored, logged, cached in query data, or returned by read RPCs.
2. At most one active token per order (partial unique index on `order_id where revoked_at is null`); issuance/reissue/revoke lock the order row and verify shop membership. Reissue revokes-then-inserts in one transaction, so failure keeps the previous link (fail-safe). Tokens do not expire (no requirement establishes a lifetime).
3. Public RPCs (`get_tracking_order`, `confirm_tracking_receipt`, `request_tracking_cancellation`, `submit_tracking_issue`) resolve the token server-side, lock the order, and return/accept only the permitted tracking payload (immutable snapshots; no internal ids, no WhatsApp number, no hashes). Invalid/revoked/guessed tokens are indistinguishable; `get_tracking_order` returns null for them and counts failures per token hash in `tracking_attempt_limits` (refused after 30 failures/15 min for that hash — the counter must not be raised over, or the transaction would roll it back; see migration 202612140002). Issue reports are capped at 5 new reports per order per hour and deduped by a client submission key.
4. Receipt confirmation moves `ready_for_collection`/`out_for_delivery` → `completed` with a `customer` history actor; already-completed is an idempotent no-op. Customer cancellation requests enter the unchanged Phase 8 `cancellation_requested` flow (seller approve invokes the existing atomic restore; rejection returns the prior status). Issue reports never change status or stock.
5. The tracking page (`/track/:token`) is public with no third-party resources; `index.html` sets `<meta name="referrer" content="no-referrer">` so the token is not leaked via Referer. API `Cache-Control` headers must be set by the hosting layer at deployment time and are not implemented in SQL.

### Phase 8/9 corrections (implemented on staging — migration 202612140003)
1. Seller-wide order reads: `list_seller_orders_all(p_shop_id uuid null, ...)` and `get_seller_order_counts_all(p_shop_id uuid null)` have the same return shape/filters as the shop-scoped RPCs but scope rows by `public.is_shop_member(shop_id)` resolved from `auth.uid()` server-side; a non-null `p_shop_id` outside that scope raises `42501`. Client-supplied ids are never trusted for scope. Shop-scoped `list_seller_orders`/`get_seller_order_counts` are unchanged in signature and remain the in-shop shortcut.
2. Search normalization: both list RPCs match WhatsApp searches by exact equality against `public.normalize_whatsapp_number(search)` (the Phase 7 normalizer: `07...`/`01...` → `+254...`, `254...`, `+254...`, `00...`, other E.164), with a digits-substring fallback for partial numbers. Both also match ordered product snapshot titles. Stored numbers are never rewritten.
3. Cancel on behalf of customer: `cancel_order` additionally accepts `pending` (it already accepted `accepted`/`processing`/`ready_for_collection`/`out_for_delivery`/`cancellation_requested`). Same transaction: order-row lock, membership check, required reason ≤500, `restore_order_stock` (previously deducted quantities only, exactly once — a no-op for pending orders), status → `cancelled`, one seller-actor history row. From `cancellation_requested` it resolves the customer's request directly to Cancelled with a single history row (no duplicate approve step); the tracking-page request → approve/reject flow is unchanged. No new status.
4. Workstream C (acceptance consistency) finding: controlled SQL evidence (phase89_corrections.sql) shows a failed multi-item acceptance leaves the order `pending`, deducts nothing, and writes no accepted history; after replenishment the same acceptance succeeds and deducts all items exactly once; a second acceptance is refused without re-deducting. Classification: **not a database transaction defect** — `accept_order` is a single transaction with the stock pre-check before any deduction. The frontend acceptance flow is non-optimistic (status comes from server refetch), so any observed "Accepted after stock error" is a stale-presentation issue (classification B/C), not data corruption; no DB change was made for C. Manual browser reproduction in the owner environment is still recommended.
5. Discovery frontend is shop-first: `useDiscoveryProducts`/`DiscoveryTab` and all `/discover?tab=products` links were removed; `/discover` lists shops only (`list_discovery_shops`). The `search_discovery_products` RPC remains in the database with no frontend caller; direct product/shop URLs and in-shop search are unaffected.

### Phase 8/9 remediation (implemented on staging — migrations 202612140004 + 202612140005)
1. Tracking action eligibility is status-driven server-side: receipt confirmation only from `ready_for_collection`/`out_for_delivery` (idempotent when already completed; refused otherwise, including via direct RPC). Issue reporting is available at any stage, never changes status/stock, and is deduped by submission key (max 5/order/hour). Cancellation requests remain eligible from `pending`/`accepted`/`processing` only. UI copy now distinguishes these actions explicitly.
2. Seller issue reports: `get_seller_order_detail` returns `issue_reports` (category, description, status, resolution note, timestamps) scoped by shop membership; sellers mark reviewed/resolved with an optional note (≤500) that becomes customer-visible on the tracking page. The seller UI section is always rendered (empty state included).
3. Cancellation-request state shows only Approve/Reject request (the direct cancel-on-behalf action is not duplicated there; approve is the single direct resolution). Labels clarified: `Record customer cancellation request` (pauses, does not cancel), `Approve cancellation request`, `Reject cancellation request` (returns to pre-request status, no restoration).
4. WhatsApp search additionally matches the leading-zero-stripped digit form, so partial local-format searches (`0712`, `0712 34`, `712-345`) match stored `+254...` numbers in both seller-wide and shop-scoped lists.
5. Public payload hygiene: `get_tracking_order` no longer exposes internal row ids (`order_items.id`, `order_status_history.id`, `order_issue_reports.id`); `list_public_products`/`get_public_product` no longer return internal `shop_id` (slug-based APIs). Remaining public identifiers are route/filter identifiers by design: `product_id` (product URLs), category ids (catalogue filters), shop/order references and slugs. Seller-facing RPCs still return UUIDs — authenticated, membership-scoped, and required for routing/mutations. No service-role credential exists in client code/bundle (anon key via env only, `src/lib/supabase.ts`).
6. Product pages expose a stable shareable product URL (`/shop/:slug/products/:productId`) with copy/native-share controls mirroring the shop page; direct load and refresh work through the SPA route + 404 fallback. Discovery remains shop-first; the customer header entry is labelled `Discover shops`.

### Subscription events
- Verify provider webhook authenticity.
- Process events idempotently.
- Keep subscription status separate from shop lifecycle state.
- Never delete shop or order data simply because a subscription expires.

## 8. Data and money

- Use UUID primary keys unless a documented reason suggests otherwise.
- Add foreign keys, constraints and indexes deliberately.
- Store timestamps in UTC.
- Use integer minor units or an exact decimal representation for money; never floating point.
- Currency for initial release: KES.
- Historical order snapshots must be immutable from normal seller product edits.

## 9. Security baseline

- RLS on all seller/private tables.
- Server-side authorization for sensitive operations.
- Input validation and rate limits.
- No secrets in source control.
- No public order-table access.
- High-entropy guest tokens; store hashes.
- Audit sensitive administrative actions.
- Test cross-tenant isolation.

## 10. Operational baseline

- Local development and staging before production.
- Automated checks for type safety, lint and build.
- Tests for transactional and authorization-sensitive workflows.
- Backups and a documented restore process before production.
- Monitoring for server errors, failed webhooks and checkout errors.
- Keep external provider integrations behind clear service boundaries.

## 11. Architecture decisions to preserve

1. Modular monolith, not microservices.
2. Supabase/PostgreSQL as the initial backend.
3. Guest checkout (Phase 7) and guest tracking (Phase 9); no customer accounts.
4. No Tokologue product payment processing.
5. No delivery-provider integration.
6. No automated order notifications by email, SMS or WhatsApp.
7. Stock deduction occurs on seller acceptance.
8. Multi-item order acceptance is all-or-nothing.
9. Historical order snapshots and event histories are preserved.
10. RLS and server-side authorization are mandatory.

Record material changes as explicit architecture decisions in this document.
