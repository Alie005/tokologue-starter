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
- Edge Functions: subscription webhooks, guest tracking token handling (Phase 9) and sensitive workflows where appropriate. No OTP orchestration.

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
- Guest tracking must validate a high-entropy token server-side and return only the relevant order's safe tracking view (Phase 9; no anonymous order-reference lookup).

## 7. Critical workflows

### Order submission
1. Validate customer name and WhatsApp number (normalized; no OTP/SMS verification; seller-initiated manual WhatsApp only, no WhatsApp Business API/auto-send).
2. Validate shop can accept orders.
3. Revalidate products, variants, prices and availability.
4. Create immutable order and item snapshots. Do not reserve or deduct inventory at submission; deduction occurs on seller acceptance (Phase 8).
5. Return the order reference for in-session confirmation only. No anonymous order-reference lookup, tracking token, or tracking URL in Phase 7 (tracking token/URL is Phase 9).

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
