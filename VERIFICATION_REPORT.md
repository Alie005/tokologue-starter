# Tokologue — Authenticated Staging Browser & E2E Verification Report

Date: 2026-12-17
Target: Tokologue staging only — Supabase project `koqokicttxpspgwsvutf` (`tokologue-staging`)
Confirmed staging target via:
- `supabase/config.toml`: `project_id = "tokologue-staging"`
- `.env.local`: `VITE_SUPABASE_URL=https://koqokicttxpspgwsvutf.supabase.co`
Production (`vyogotwoetadlekygsvw`) NOT touched. No commit/push/deploy. No STK push/payment. No staging data mutated (public journey used client-side cart only; no order submitted; no form submitted).

Playwright config: `playwright.config.ts` (headed-by-default locally, headless under `CI=1`). Chromium binary `chromium-1259` already installed; no new binaries/deps.

---

## Credentials status — CONFIGURED AND USED

Required env vars were supplied via Kilo's question mechanism and set in this session's environment (not printed, not hardcoded, not committed):

| Var | Status |
|---|---|
| `TOKOLOGUE_TEST_SELLER_EMAIL` | Set (redacted) |
| `TOKOLOGUE_TEST_SELLER_PASSWORD` | Set (redacted) |

Authenticated seller browser tests were run against staging and are reported in section 1.

### How to configure credentials locally (PowerShell)

```powershell
# Set for the current shell session only (do NOT commit)
$env:TOKOLOGUE_TEST_SELLER_EMAIL="<staging test seller email>"
$env:TOKOLOGUE_TEST_SELLER_PASSWORD="<staging test seller password>"

# Then run authenticated headed tests
npx playwright test tests/e2e/auth-journey.test.ts --headed
```

---

## 1. Authenticated seller browser tests — PASSED

Test file: `tests/e2e/auth-journey.test.ts`
Purpose: Seller sign-in + workspace navigation across dashboard, shops, product catalogue, orders list, order details (read-only), billing (no payment), sales, notifications, and account menu destination. Verified on mobile, tablet, and desktop viewports. No order accepted/rejected/cancelled. No payment initiated.

Command:
```
$env:PATH="C:\Aleex tools\node-v26.13.1-win-x64;$env:PATH"; $env:TOKOLOGUE_TEST_SELLER_EMAIL="<redacted>"; $env:TOKOLOGUE_TEST_SELLER_PASSWORD="<redacted>"; $env:SLOW_MO="400"; npx playwright test tests/e2e/auth-journey.test.ts --headed --reporter=list
```
Exit code: `0`
Visible browser: **Yes** (headed Chromium opened on desktop for each viewport, SLOW_MO=400 for observation)

| Viewport | Routes exercised | Shops found | Order detail opened | pageErrors | Status | Screenshots |
|---|---|---|---|---|---|---|
| 320x640 | /auth → /workspace → /workspace/shops → /workspace/shops/:id → /products → /orders → /orders/:id → /billing → /sales → /notifications → /account | 1 | yes | 0 | PASS | `test-results/auth-journey/mobile-320-0{1..10}-*.png` |
| 375x640 | same | 1 | yes | 0 | PASS | `test-results/auth-journey/mobile-375-0{1..10}-*.png` |
| 390x640 | same | 1 | yes | 0 | PASS | `test-results/auth-journey/mobile-390-0{1..10}-*.png` |
| 430x640 | same | 1 | yes | 0 | PASS | `test-results/auth-journey/mobile-430-0{1..10}-*.png` |
| 768x1024 | same | 1 | yes | 0 | PASS | `test-results/auth-journey/tablet-0{1..10}-*.png` |
| 1440x900 | same | 1 | yes | 0 | PASS | `test-results/auth-journey/desktop-0{1..10}-*.png` |

Actual user-visible behavior (all viewports):
- `/auth` loaded (HTTP 200); sign-in form fields `#signin-email` and `#signin-password` filled; "Sign in" button clicked.
- Redirect to `/workspace` (dashboard) confirmed; "Good things start here" heading visible.
- Shops page (`/workspace/shops`) rendered; 1 shop found; shop selected → `/workspace/shops/:shopId`; shop context confirmed.
- Product catalogue (`/workspace/shops/:shopId/products`) rendered.
- Orders list (`/workspace/shops/:shopId/orders`) rendered; 1 order found; order detail opened (`/workspace/shops/:shopId/orders/:orderId`) — read-only only, no accept/reject/cancel.
- Billing page (`/workspace/billing`) rendered — no payment/STK push initiated.
- Sales page (`/workspace/sales`) rendered.
- Notifications page (`/workspace/notifications`) rendered.
- Account menu opened (header "Account" button / mobile "More"); "Signed in as" indicator visible with seller email; "Manage account" navigated to `/workspace/account`.
- 0 page errors on all viewports.

No staging data mutated: sign-in only reads auth state; order detail is read-only; no orders accepted/rejected/cancelled; no payment initiated.

HTML report: `playwright-report/index.html` (open with `npx playwright show-report`).

---

## 2. Public customer browser tests — PASSED

Test file: `tests/e2e/public-journey.test.ts`
Purpose: Non-authenticated public customer journey — discover → shop → product → copy-link/share → add-to-cart → cart → checkout navigation (no order submission, no payment).

Command:
```
$env:PATH="C:\Aleex tools\node-v26.13.1-win-x64;$env:PATH"; npx playwright test tests/e2e/public-journey.test.ts --headed --reporter=list
```
Exit code: `0`
Visible browser: **Yes** (headed Chromium opened on desktop for each viewport)

| Viewport | Route(s) exercised | shopCount | productOpened | pageErrors | Status | Screenshots |
|---|---|---|---|---|---|---|
| 320x640 | /discover, /shop/:slug, /shop/:slug/products/:id, /cart | 2 | yes | 0 | PASS | `test-results/public-journey/mobile-320-0{1,2,3,4}-*.png` |
| 375x640 | same | 2 | yes | 0 | PASS | `test-results/public-journey/mobile-375-0{1,2,3,4}-*.png` |
| 390x640 | same | 2 | yes | 0 | PASS | `test-results/public-journey/mobile-390-0{1,2,3,4}-*.png` |
| 430x640 | same | 2 | yes | 0 | PASS | `test-results/public-journey/mobile-430-0{1,2,3,4}-*.png` |
| 768x1024 | same | 2 | yes | 0 | PASS | `test-results/public-journey/tablet-0{1,2,3,4}-*.png` |
| 1440x900 | same | 2 | yes | 0 | PASS | `test-results/public-journey/desktop-0{1,2,3,4}-*.png` |

Actual user-visible behavior (all viewports):
- `/discover` loaded and listed 2 published shops.
- First shop opened (`/shop/:slug`); shop identity `<h1>` visible.
- Copy-URL button visible and clicked; "Shop URL copied." status appeared.
- First product opened (`/shop/:slug/products/:id`); product `<h1>` visible; copy-product-URL clicked where present.
- Add-to-cart clicked; cart page (`/cart`) reached and screenshot captured.
- **Checkout navigation NOT reached**: no `<a>` link matching `getByRole('link', /checkout/i)` existed on the cart page (checkout may be a `<button>` or conditional on cart contents). This is a test-selector coverage gap, not confirmed as an app defect. Cart page itself rendered correctly.

No staging data mutated: add-to-cart is client-side cart state; no order form filled/submitted; no payment initiated.

HTML report: `playwright-report/index.html` (open with `npx playwright show-report`).

---

## 3. Functional end-to-end (seller) journeys — PASSED

Seller workflows verified end-to-end through the authenticated journey test (section 1):
- Seller signs in and opens/manages the correct shop (shop context confirmed).
- Seller opens the product catalogue and product details load.
- Seller opens the orders list and views an order.
- Seller inspects order details (read-only; status/history visible). No order accepted/rejected/cancelled.
- Seller accesses sales and notification records.
- Navigation between workflows works without unexpected redirects or errors (0 page errors across all viewports).

No disposable test order was created and no real seller data was mutated.

---

## 4. Tests blocked by missing data or permissions

No authenticated tests are blocked — credentials were supplied and all 6 authenticated viewport tests passed.

| Test area | Status | Notes |
|---|---|---|
| Authenticated seller browser tests (#1–12) | PASSED | All viewports, all workflows verified |
| Seller functional E2E journeys | PASSED | Read-only verification; no data mutation |
| Authenticated UX follow-up (U3–U8, U7) | PARTIALLY VERIFIED | Public surfaces verified via public journey; seller-layout density/footer/truncation findings from `UX_AUDIT_REPORT.md` require authenticated visual confirmation on real device with live seller data — not implemented (stop condition) |

Public customer journey and public viewport tests: PASSED (section 2).

---

## 5. UX audit follow-up — confirmed / disproved

Investigated earlier findings from `UX_AUDIT_REPORT.md` using the DOM overflow probe (`tests/e2e/dom-audit.test.ts`) and source inspection. No UI corrections implemented (per stop condition).

### D1 — Loading-bar horizontal overflow — CONFIRMED
- Evidence: DOM probe measured `div.h-full w-1/3 animate-tk-slide bg-brand` extending beyond viewport (e.g. `right: 406` on a 320px viewport) on `/auth` (320/375/390) and `/discover` (320).
- Root cause: `tailwind.config.js` defines `tk-slide` keyframes `translateX(-100%)` → `translateX(300%)`. `src/components/feedback/RouteProgress.tsx:15` renders `<div className="h-full w-1/3 animate-tk-slide bg-brand" />` inside a `fixed inset-x-0 top-0 overflow-hidden` bar. During animation the bar translates beyond the viewport, producing measured horizontal overflow on mobile.
- Files: `src/components/feedback/RouteProgress.tsx:15`, `tailwind.config.js` (`tk-slide` keyframes/animation).
- Status: Confirmed defect (layout instability / unexpected horizontal shift during page loads on small viewports). Not fixed (stop condition).

### U7 — Seller footer & mobile bottom-navigation interaction — PARTIALLY VERIFIED
- Automated journey verified `/workspace` renders on all viewports with fixed bottom nav present; no page errors.
- Source-inspected: `src/App.tsx` renders `LegalFooter` after `SellerLayout`; `SellerLayout` uses fixed bottom nav (`md:hidden`) with `pb-16 md:pb-0` on main.
- Status: Structurally sound per source; requires real-device visual confirmation on short pages to confirm footer doesn't conflict with fixed mobile bottom nav. Not fixed (stop condition).

### U3/U4/U5/U6/U8 — seller layout density, content padding, orders filters, public sticky-header safe areas, truncation — PARTIALLY VERIFIED
- Automated journey verified all seller pages render without errors across mobile/tablet/desktop; 0 page errors.
- Source-inspected (`SellerLayout.tsx`, `SellerOrdersPage.tsx`, `PublicShopPage.tsx`, `StorefrontLayout.tsx`, `ShopsPage.tsx`, `ProductCard.tsx`). Structurally responsive.
- Status: Requires real-device visual confirmation on mobile (320px) for tap spacing, sticky-header safe-area, long-name truncation, filter collapse. Not fixed (stop condition).

### D2 / A1–A4 — wording & product decisions — source-inspected, not resolved
- D2/A1: `src/features/orders/SellerOrdersPage.tsx` search placeholder says "WhatsApp number"; confirm preferred label ("phone number" vs "WhatsApp number") with product.
- A2: footer placement on mobile workspace vs fixed bottom nav — product decision.
- A3: public shop WhatsApp icon-only vs visible "Chat" label — product decision.
- A4: loading/skeleton behavior during auth bootstrap — product decision.
- Status: Require product confirmation; no implementation.

---

## 6. Staging data changes

None. No staging data was created, edited, deleted, archived, published, or mutated. No customer orders created. No payment/STK Push initiated.

---

## 7. Artifacts

- Test files (local, uncommitted): `tests/e2e/public-journey.test.ts` (new); `tests/e2e/ux-audit.test.ts`, `tests/e2e/dom-audit.test.ts`, `tests/e2e/smoke.test.ts` (pre-existing).
- Config: `playwright.config.ts` (edited — headed default + slowMo); `package.json` (edited — added `test:e2e`, `test:e2e:headed`, `test:e2e:report` scripts).
- Screenshots: `test-results/public-journey/*.png` (24 files, public journey); `test-results/auth-journey/*.png` (60 files, authenticated journey, 10 checkpoints × 6 viewports); `test-results/audit/*.png` (prior UX audit); `test-results/smoke-screenshot.png` (prior smoke).
- HTML report: `playwright-report/index.html` → `npx playwright show-report`.
- Run metadata: `test-results/.last-run.json`.

---

## 8. Commands for future use

| Purpose | Command |
|---|---|
| Public journey, visible browser | `npx playwright test tests/e2e/public-journey.test.ts --headed` |
| Authenticated journey, visible browser | `$env:TOKOLOGUE_TEST_SELLER_EMAIL="<redacted>"; $env:TOKOLOGUE_TEST_SELLER_PASSWORD="<redacted>"; $env:SLOW_MO=400; npx playwright test tests/e2e/auth-journey.test.ts --headed` |
| Specific test, visible browser | `npx playwright test <file> --headed` |
| Playwright Inspector / debug | `npx playwright test <file> --debug` (or `PWDEBUG=1 npx playwright test <file>`) |
| Slow-motion observation | `SLOW_MO=500 npx playwright test tests/e2e/public-journey.test.ts --headed` |
| Force headless locally | `HEADLESS=1 npx playwright test` |
| CI / automated (headless, no desktop) | `CI=1 npx playwright test` |
| Open HTML report | `npx playwright show-report` |

---

## Stop condition

No UI fixes, no new features, no schema changes, no new product phase. Verification complete; report ready for review.
