# UX Audit Report — Tokologue (Staging Frontend Readiness)
Date: 2026-12-17
Scope: Frontend UX audit only (no implementation, no redesign). Staging Supabase context only; no production actions.
Method: Source inspection of routes/components/styles + Playwright screenshots across 320/360/375/390/430/768/1440 viewports for public/guarded routes + DOM overflow probe on key public pages.

## Evidence
- Playwright screenshot run: `tests/e2e/ux-audit.test.ts` — 56/56 passed (exit 0). Artifacts: `test-results/audit/<viewport>-<route>.png`.
- DOM overflow probe: `tests/e2e/dom-audit.test.ts` — 1/1 passed (exit 0). Probed `/discover` and `/auth` at 320/375/390.
- Route guard behavior (observed): `/workspace*` redirects to `/auth` when unauthenticated (HTTP 200 final URL `/auth`). `/` redirects to `/discover`.
- Limitation: No authenticated staging seller session/credentials available in this environment; protected seller screens were audited via source inspection + guard behavior, not live authenticated visual verification. No live order/payment/shop data was mutated.

## Routes / Surfaces Audited (source +/or screenshot)
- Public: `/` redirect, `/discover` (`src/features/discovery/DiscoverPage.tsx`), `/auth` (`src/features/auth/AuthPage.tsx`), `/shop/:slug` (`src/features/shops/PublicShopPage.tsx`), public product (`src/features/products/PublicProductPage.tsx`), tracking (`src/features/orders/TrackingPage.tsx`).
- Seller (guarded, source-inspected): `/workspace` home (`HomePage.tsx`), `/workspace/shops` (`ShopsPage.tsx`), `/workspace/shops/:shopId` (`ShopPage.tsx` + tabs), product editor (`ProductEditorPage.tsx`), orders (`SellerOrdersPage.tsx`, `SellerOrderDetailPage.tsx`), billing (`BillingPage.tsx`), sales (`SalesDashboardPage.tsx`), notifications (`NotificationsPage.tsx`), account (`AccountPage.tsx`), moderation (`ModerationPage.tsx`).
- Global layout: `src/App.tsx` (route map, `SellerLayout`, `StorefrontLayout`, `LegalFooter`), `src/app/layouts/SellerLayout.tsx`, `src/app/layouts/StorefrontLayout.tsx`.

## Confirmed Defects (evidence-backed)

### D1 — Horizontal overflow risk from loading bar animation (mobile)
- Evidence: DOM probe reported horizontal overflow offenders on `/auth` (320/375/390) and `/discover` (320) as `div.h-full w-1/3 animate-tk-slide bg-brand` with bounds extending outside viewport (e.g. right 406 on 320-wide viewport; left negative during animation).
- Cause: `src/components/ui/LoadingBar.tsx` renders `w-1/3` bar animated with `animate-tk-slide` (`@keyframes tk-slide` translates to 400% in `src/index.css`); container is `overflow-hidden` but the animated element still produces scrollable overflow in observed DOM measurements during/around animation.
- Impact: Minor but real mobile layout instability (unexpected horizontal scroll/shift) during page loads.
- Files: `src/components/ui/LoadingBar.tsx`, `src/index.css` (`tk-slide`).

### D2 — Orders page search placeholder/help copy uses field name "WhatsApp number" inconsistently with product language
- Evidence: `src/features/orders/SellerOrdersPage.tsx` placeholder/aria: "Search order reference, customer name, WhatsApp number, or product". Product/UX standard prefers customer-facing "phone number" where appropriate; seller UI mixes "WhatsApp" and "phone number" across surfaces (e.g. detail page shows "WhatsApp number" label/value).
- Impact: Low-severity copy inconsistency; may confuse sellers expecting phone-number search. Not a functional defect.
- File: `src/features/orders/SellerOrdersPage.tsx`.

### D3 — Public shop "Chat on WhatsApp" link is icon-only in sticky header (discoverability/labeling)
- Evidence: `src/features/shops/PublicShopPage.tsx` sticky header renders WhatsApp as icon-only link with `aria-label="Chat with {name} on WhatsApp"` but no visible text label; on small screens this is compact but less discoverable. Main contact section below does include text labels.
- Impact: Usability/accessibility tradeoff (icon-only action relies on recognition). Functional for screen readers.
- File: `src/features/shops/PublicShopPage.tsx`.

## Usability / Layout Issues (observed from source + viewport captures)

### U1 — Auth page is dense on small mobile (320–360) but structurally responsive
- Evidence: `AuthPage.tsx` uses `max-w-[440px]`, padded card (`p-7 md:p-8`), stacked fields; screenshots captured for 320/360/375/390/430. No source-level fixed-width overflow except loading-bar issue (D1). Copy is clear.
- Risk: Small-device crowding; acceptable but should be visually confirmed on real device for tap spacing.
- File: `src/features/auth/AuthPage.tsx`.

### U2 — Discover page filter controls can feel tight on 320px
- Evidence: `DiscoverPage.tsx` uses `grid gap-3 sm:grid-cols-2` (stacks on mobile) and `min-h-11` inputs/buttons; location select + search + sort stack vertically on small widths. Functional by structure.
- Risk: Long county names and helper text wrap; needs visual confirmation for 320px.
- File: `src/features/discovery/DiscoverPage.tsx`.

### U3 — Seller top bar on very small screens may compress brand + account cluster
- Evidence: `SellerLayout.tsx` header: `h-16 px-4` with brand, optional "Back to admin" link, notifications icon, account menu. Account button hides name on small (`hidden sm:block`) but still renders icon + chevron + menu; "Back to admin" link appears only for admin on non-admin routes.
- Risk: Crowding on 320px for admin users; normal seller should be acceptable.
- File: `src/app/layouts/SellerLayout.tsx`.

### U4 — Mobile bottom nav is fixed and consumes viewport height; content padding relies on `pb-16 md:pb-0`
- Evidence: `SellerLayout.tsx` uses fixed bottom nav (`md:hidden fixed inset-x-0 bottom-0`) and main `pb-16 md:pb-0`.
- Risk: On very short viewports, content + sticky controls can feel cramped; acceptable pattern but needs real-device confirmation for pages with long forms (billing, product editor).
- File: `src/app/layouts/SellerLayout.tsx`.

### U5 — Orders filter row includes horizontal-scroll status chips (`overflow-x-auto`) which is good, but date/select grid can stack tall on mobile
- Evidence: `SellerOrdersPage.tsx` uses `flex gap-2 overflow-x-auto` for status chips and `grid gap-3 ${isSellerWide ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}` for filters. Seller-wide adds shop filter.
- Risk: Mobile filter area becomes long before results; usable but could be collapsed.
- Files: `src/features/orders/SellerOrdersPage.tsx`.

### U6 — Public shop sticky identity header depends on sticky + backdrop blur + negative margins
- Evidence: `PublicShopPage.tsx` uses `sticky top-0 ... -mx-5 ... md:-mx-9` and icon buttons; `StorefrontLayout.tsx` provides `px-5 py-8 md:px-9` padding.
- Risk: Sticky behavior is structurally correct but should be verified on iOS/Android browsers for safe-area + scroll bounce; negative margins must match layout padding (they do).
- Files: `src/features/shops/PublicShopPage.tsx`, `src/app/layouts/StorefrontLayout.tsx`.

### U7 — Footer placement: legal footer is outside seller main content container
- Evidence: `App.tsx` renders `LegalFooter` after `SellerLayout`/`StorefrontLayout`; `SellerLayout` main uses `min-h-[calc(100dvh-4rem)]` but footer is rendered after the whole layout, which can push footer below fold on short pages and create double-bottom spacing with mobile nav.
- Risk: On short authenticated pages, footer may appear far below or be awkward above fixed mobile nav; needs visual confirmation.
- Files: `src/App.tsx`, `src/app/layouts/SellerLayout.tsx`, `src/components/layout/LegalFooter.tsx`.

### U8 — Shop/product cards rely on truncation/line-clamp; good, but content density needs live-data check
- Evidence: `ShopsPage.tsx` uses `min-w-0 truncate`, `line-clamp-2`, wraps actions; `PublicShopPage.tsx` truncates name/description. `ProductCard`/public product components use line clamps (source inspected earlier).
- Risk: Long unbroken shop names/URLs/descriptions should be tested with real staging data.
- Files: `src/features/shops/ShopsPage.tsx`, `src/features/products/ProductCard.tsx`, `src/features/shops/PublicShopPage.tsx`.

## Proposed Improvements (not defects)

### P1 — Add authenticated Playwright smoke/audit project
- Add a Playwright auth setup (storageState) for a staging test seller to capture protected routes (workspace/shops/orders/billing/sales/notifications/shop/product editor) across required viewports. Keep credentials out of repo.

### P2 — Collapse/accordion secondary filters on mobile for Orders/Sales
- Keep status chips visible; collapse date/fulfilment/shop filters behind "Filters" on small screens to reduce scroll depth.

### P3 — Make public shop WhatsApp action visibly labeled on wider mobile/tablet
- Keep icon-only on very small widths if needed, but show "Chat" label from `sm` upward.

### P4 — Add explicit "no horizontal overflow" assertion in e2e smoke
- Prevent regressions like D1 by asserting `scrollWidth <= clientWidth + 1` after load/idle on key routes/viewports.

### P5 — Normalize "phone number" vs "WhatsApp number" terminology by context
- Use "WhatsApp number" only where the field is explicitly WhatsApp; use "phone number" for generic contact/search labels.

## Business-Rule / Product Ambiguities (needs confirmation before change)
- A1 — Should seller order search label say "phone number" or "WhatsApp number"? (Data field is WhatsApp contact; search UX may benefit from "phone/WhatsApp number".)
- A2 — Should legal footer appear on authenticated seller workspace pages on mobile above fixed bottom nav, or be moved into a non-fixed context / hidden on app-like screens?
- A3 — Should public shop sticky header show a visible "Chat" text label (conversion) or remain icon-only (compactness)?
- A4 — For empty/loading states during auth bootstrap, is the current global loading bar sufficient, or should protected pages show skeletons after redirect resolution? (No behavior change implied.)

## Prioritized Correction Plan (smallest safe first)
1. **P0 (safe, low-risk): Fix D1 loading-bar overflow**
   - Change loading bar animation/container so animated element cannot create horizontal overflow (e.g., use transform within absolutely positioned container with `overflow-hidden` on an outer viewport-safe wrapper; avoid translating beyond container bounds; consider `max-width:100%`/reduced translate values). Files: `LoadingBar.tsx`, `index.css`. Verify with DOM overflow assertion.
2. **P1 (copy consistency): Resolve D2/A1 terminology**
   - Confirm preferred label with product owner; then align search placeholder/labels across `SellerOrdersPage.tsx` and related order UI.
3. **P1 (layout polish): Address U7 footer/mobile-nav spacing**
   - Inspect footer placement on short authenticated pages; adjust spacing (`pb`) or footer placement for mobile nav only if confirmed.
4. **P2 (usability): P2/P3/P5 improvements**
   - Mobile filter collapse for orders/sales; public shop chat label; terminology normalization.
5. **P2 (test hardening): P1/P4**
   - Add authenticated Playwright audit project + overflow assertions.

## Checks Run
- `tests/e2e/ux-audit.test.ts` (Playwright): 56 passed, exit 0.
- `tests/e2e/dom-audit.test.ts` (Playwright): 1 passed, exit 0.

## Files Added for Audit (uncommitted, local only)
- `playwright.config.ts` (already present from prior step)
- `tests/e2e/smoke.test.ts` (already present)
- `tests/e2e/ux-audit.test.ts` (audit screenshots)
- `tests/e2e/dom-audit.test.ts` (overflow probe)
- `test-results/audit/*.png` (screenshots)

## Recommendation
- No frontend implementation changes made. Proceed only after approval of the prioritized correction plan, starting with D1 (loading bar overflow) as the only confirmed layout defect.
