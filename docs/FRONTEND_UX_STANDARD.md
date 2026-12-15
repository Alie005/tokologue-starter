# Tokologue Front-End UX Standard

**Status:** Mandatory for every front-end change.
**Install at:** `docs/FRONTEND_UX_STANDARD.md`, and add this line to `.kilocode/rules/project.md` under "Source of truth":

```
- docs/FRONTEND_UX_STANDARD.md   (mandatory for every front-end change)
```

**Scope:** How the front-end is structured, how it navigates, how it loads, how it gives feedback and how it behaves on a phone. This document **does not add product features and does not change business rules**. Where it touches a product rule it quotes the PRD. If this document ever appears to add or contradict product behaviour, **the PRD wins**, and the agent must stop and ask.

**Order of authority:** `docs/PRD.md` → `docs/TECHNICAL_BLUEPRINT.md` → `docs/IMPLEMENTATION_PLAN.md` → this document.

---

## Contents

1. What Tokologue is (the UX-relevant facts)
2. Design principles
3. Architecture: routes, layouts, folders
4. Mobile-first system and page templates
5. Component behaviour (buttons, forms, dialogs and the rest)
6. The Tokologue loading system
7. The feedback system (toasts that fade, banners, inline messages)
8. Scenario catalogue (every journey and how to implement it)
9. Data-fetching behaviour (TanStack Query)
10. Light-weight rules and budgets
11. Accessibility, language and copy
12. Commands
13. Definition of Done, anti-patterns, review checklist
14. Open decisions for the product owner
15. Changelog

---

## 1. What Tokologue is (the UX-relevant facts)

Quoted or summarised from the PRD. Everything in this document serves these facts.

**Tokologue is a digital catalogue and order-management platform** for businesses and independent sellers. Sellers present products, receive **structured orders**, manage **optional inventory** and update **order progress**. It *complements* WhatsApp and social media; it does not replace them. Buyers and sellers arrange **payment and delivery independently**.

**Three main experiences** (PRD §3):

| # | Experience | Who | Device bias |
|---|---|---|---|
| 1 | **Seller dashboard** | Signed-in seller | Phone and desktop |
| 2 | **Customer discovery and shop browsing** (central directory *and* standalone shareable shop links) | Anyone, no account | **Phone first** (links arrive via chats and social media) |
| 3 | **Customer ordering (Phase 7) and guest order tracking (Phase 9)** | Guest, no account | **Phone first** |

**Hard product boundaries that shape the UX:**

- **No customer accounts.** Customers are guests. There is no "customer login", "my account", "my orders" list or customer list for the seller. (So the sidebar must never contain a "Customers" item.)
- **No payment processing and no delivery service** by Tokologue. Copy must never imply Tokologue takes payment or delivers.
- **Guest checkout:** name and WhatsApp number (no OTP/SMS verification) before submission; **one order = one shop**; fulfilment is delivery or collection as configured by the shop; submission creates a **Pending** order (not an accepted one).
- **Guest confirmation is in-session (Phase 7) plus a private tracking link (Phase 9):** order reference and the raw tracking token are returned once from submission and shown on the confirmation page (also kept for the tab session so a refresh still finds the link). There is no anonymous order-reference lookup. **Private tracking link** per order: customers check status by visiting it; sellers generate/reissue/revoke it from the order page and share it manually. **No automated email/SMS/WhatsApp notifications** in the initial release; the seller sees **dashboard order indicators** instead.
- **Shop states:** Draft, Published, Unlisted, Temporarily closed, Suspended, Deleted. Unlisted shops work by direct link but are not in discovery. Temporarily closed shops stay visible but cannot take new orders. Shop name can change; the public URL stays stable.
- **One 28-day trial** starts when the seller explicitly publishes their first shop; it covers only that first shop (Phase 10). Accounts already on the earlier shared 30-day trial keep grandfathered coverage until its original end. Other shops require a paid plan (Billing).
- **Inventory** is tracked or untracked per product. Zero-stock products may stay visible with ordering disabled.
- **Complaints are allegations, not findings.** Never show raw complaint counts as proof of misconduct.
- **Currency is KES**, money is never floating point.

**Where the build is now** (IMPLEMENTATION_PLAN): Phases 1–10 are built (database/auth/shops/catalogue/inventory/discovery/checkout/order management/guest tracking/subscriptions+billing+sales records). Phases 11–12 (trust/admin, production readiness) are **not built**. Every scenario in section 8 is tagged **[BUILT]** or **[PHASE n]**. **Do not build a [PHASE n] screen before that phase is started.**

---

## 2. Design principles

1. **One app, two products.** The seller console and the customer storefront are separate layouts with separate chrome. They never borrow each other's UI.
2. **Mobile first, always.** Design at 360px, enhance upward. A feature that works only on desktop is unfinished.
3. **Navigation never reloads the app.** In-app moves are client-side. The shell stays put; only the content area changes.
4. **The URL is the state.** Current shop, tab, search, filters, sort and page live in the URL, so refresh, back button and shared links all work.
5. **Nothing clickable does nothing.** Unbuilt features are hidden (or shown as clearly inert "Coming soon" text, never a link).
6. **One primary action per screen section.** Everything else is secondary.
7. **Tell the user what is happening.** Every action has a pending state, an outcome message and a next step. Every list has loading, empty, error and filtered-empty states.
8. **Plain language.** Seller and customer words, not database words. Never expose "slug", "lifecycle", "RLS", "record retained for audit" in primary UI.
9. **Light by default.** Fast on a mid-range phone on 3G/4G. No new dependency without approval. Animations are CSS-only.
10. **Do not invent.** If the PRD does not say it, do not build it; list it in section 14 and ask.

---

## 3. Architecture: routes, layouts, folders

### 3.1 Route tree

Use nested routes with layout routes and `<Outlet />`. The tree below shows **today's** routes plus **placeholders for later phases** (commented).

```tsx
<Routes>
  {/* Signed-out entry. Today: redirect to /auth. Phase 6: becomes the discovery directory (see §14) */}
  <Route path="/" element={<IndexRedirect />} />

  <Route element={<AuthRoute />}>
    <Route path="/auth" element={<AuthScreen />} />
  </Route>

  {/* CUSTOMER STOREFRONT: public, no login */}
  <Route element={<StorefrontLayout />}>
    <Route path="/shop/:slug" element={<StorefrontShopPage />} />
    <Route path="/shop/:slug/products/:productId" element={<StorefrontProductPage />} />
    {/* [PHASE 6] /discover, /search */}
    {/* [PHASE 7] /shop/:slug/cart, /shop/:slug/checkout, /shop/:slug/order-confirmed */}
        <Route path="/track/:token" element={<TrackingPage />} /> {/* [PHASE 9] private tracking link; token never in title/analytics */}
  </Route>

  {/* SELLER CONSOLE: signed in */}
  <Route element={<ProtectedRoute />}>
    <Route element={<SellerAccountGate />}>        {/* loads seller account ONCE; handles loading/error/onboarding inside the shell */}
      <Route element={<SellerLayout />}>           {/* sidebar, top bar, mobile tab bar, <Outlet/> */}
        <Route path="/workspace" element={<HomePage />} />
        <Route path="/workspace/shops" element={<ShopsPage />} />
        <Route path="/workspace/shops/:shopId" element={<ShopPage />}>
          <Route index element={<ShopOverviewTab />} />
          <Route path="products" element={<ShopProductsTab />} />
          <Route path="details" element={<ShopDetailsTab />} />
          <Route path="visibility" element={<ShopVisibilityTab />} />
        </Route>
        <Route path="/workspace/shops/:shopId/products/:productId" element={<ProductPage />} />
        <Route path="/workspace/products" element={<AllProductsPage />} />
        <Route path="/workspace/account" element={<AccountPage />} />
        {/* [PHASE 5] stock is a product/variant property; surface inside ProductPage first (see §14) */}
        <Route path="/workspace/shops/:shopId/orders" element={<SellerOrdersPage />} />
        <Route path="/workspace/shops/:shopId/orders/:orderId" element={<SellerOrderDetailPage />} />
        {/* /workspace/orders redirects (optional ?shopId=) */}
        <Route element={<ModeratorRoute />}>
          <Route path="/workspace/moderation" element={<ModerationPage />} />
        </Route>
      </Route>
    </Route>
  </Route>

  <Route path="*" element={<NotFoundPage />} />
</Routes>
```

Rules:
- **Old URLs must keep working** via `<Navigate replace>`: `/workspace/products?shopId=X` → `/workspace/shops/X/products`; `/workspace/products/:id` → redirect to the new product URL once its shop is known.
- Keep `basename={import.meta.env.BASE_URL}` and the GitHub Pages `404.html` fallback. The planned host is Cloudflare Pages; do not hard-code GitHub paths anywhere. In-app links use `<Link to="/…">` (the router adds the base). Absolute URLs for sharing use the existing `buildPublicShopUrl`.
- Replace the catch-all `<Navigate to="/">` with a real **NotFoundPage** (friendly message and one link back).
- **Lazy-load** each layout's pages with `React.lazy` + `Suspense` so the storefront does not download the seller console (§10).

### 3.2 Layouts

| Layout | Used by | Contains |
|---|---|---|
| `SellerLayout` | every `/workspace/*` page | desktop sidebar, mobile bottom tab bar, top bar (shop switcher, user menu), `<main id="main">`, toast region, route progress bar |
| `StorefrontLayout` | `/shop/*`, later `/track/*` | shop-branded header, `<main id="main">`, footer "Powered by Tokologue", toast region |
| (auth page) | `/auth` | existing two-column auth screen, brand panel hidden on mobile but **brand mark shown at top on mobile** |

**No page renders its own `min-h-screen`, sidebar, header or `<main>`.** Layouts own them.

### 3.3 Folders

Follow the blueprint's feature folders. Add only:

```text
src/
  app/
    routes.tsx
    layouts/ SellerLayout.tsx  StorefrontLayout.tsx
  components/              shared, feature-agnostic (§5)
    brand/ TokologueMark.tsx  BrandLoader.tsx
    feedback/ ToastProvider.tsx  Skeleton.tsx  EmptyState.tsx  ErrorState.tsx  RouteProgress.tsx
    ui/ Button.tsx  FormField.tsx  ConfirmDialog.tsx  Drawer.tsx  Tabs.tsx  StatusBadge.tsx  PageHeader.tsx  Breadcrumbs.tsx
  lib/
    copy.ts                central UI wording (status labels, messages)
    useDelayedFlag.ts  useDocumentTitle.ts
```

File limits: **page files ≤ 250 lines, any file ≤ 300 lines** (currently `ShopList.tsx` ≈ 590, `ProductCataloguePage.tsx` ≈ 710, `ProductDetailPage.tsx` ≈ 640). Split before adding more.

URL state: use `useSearchParams` for `q`, `sort`, `status`, `category`, `page`, `view`. Debounce `q` by ~300 ms. Use `replace: true` for filter changes, `push` for real navigation.

---

## 4. Mobile-first system and page templates

### 4.1 Rules

| Topic | Standard |
|---|---|
| Breakpoints | Tailwind defaults: base (≥0) = phone, `sm` 640, `md` 768, `lg` 1024, `xl` 1280. **Write unprefixed classes for phones, then `sm:`/`md:`/`lg:` to enhance. Do not use `max-*:` variants.** |
| Test widths | **360, 390, 768, 1024, 1280.** No horizontal scroll at any width. |
| Page padding | `px-4` phone, `md:px-6`, `lg:px-8`. One container class per layout. Seller content `max-w-6xl`; forms `max-w-2xl`; storefront `max-w-5xl` for header **and** grid alike. |
| Viewport height | Use `min-h-dvh` / `h-dvh`, **not** `min-h-screen` / `100vh` (mobile browser bars make `vh` wrong). |
| Safe areas | Add `viewport-fit=cover` to the viewport meta. Bottom bars add `pb-[env(safe-area-inset-bottom)]`. |
| Touch targets | **Minimum 44×44 px** for every button, link-button, tab, icon button, checkbox row and select. Current `px-3 py-2 text-sm` buttons are ~36 px and must grow on phones (`min-h-11`). |
| Input text size | **16 px on phones** (`text-base sm:text-sm`). The current shared `inputClasses` uses `text-sm` (14 px), which makes iOS Safari zoom the page when a field is focused. |
| Input types | `type="email"`, `type="tel" inputMode="tel"`, price `inputMode="decimal"`, search `type="search"`, plus correct `autocomplete`. This brings up the right phone keyboard. |
| Hover | Nothing may depend on hover. Set `future: { hoverOnlyWhenSupported: true }` in `tailwind.config.js` so `hover:` styles do not stick after a tap. |
| Thumb zone | Primary actions on long phone screens sit in a **sticky bottom action bar** (not fixed over the keyboard: use `sticky bottom-0`). |
| Text overflow | Every flex child that holds text has `min-w-0`; titles use `truncate` or `line-clamp-2`. Long names and URLs must not break the layout. |
| Tables | Do not use wide tables on phones. Under `sm`, render rows as stacked cards. |
| Images | Always reserve space with `aspect-[4/3]` (or `aspect-square`), `width`/`height` or aspect box, `loading="lazy"`, `decoding="async"`. The first visible image uses `fetchpriority="high"` and is not lazy. |
| Scroll | Never trap or hijack scroll or pull-to-refresh. Lock body scroll only while a dialog or drawer is open. |
| Orientation | Layout must survive landscape phones (no fixed-height content areas). |
| Zoom | Never disable pinch zoom. |
| Network | Assume slow, intermittent mobile data (§6, §9, §10). |

### 4.2 Typography and spacing (use existing tokens; do not change the palette)

- Colours stay as configured: `ink`, `muted`, `canvas`, `line`, `brand`, `brand-dark`, `brand-soft`, `accent`, `shadow-soft`. This work is about structure, not colour.
- Scale: page title `text-2xl md:text-3xl font-semibold`, section title `text-lg font-semibold`, body `text-base` on phones (`text-sm` allowed in dense desktop UI), helper `text-xs` only for secondary hints (≥ 12 px).
- Spacing in 4-px steps; section gap `space-y-6` phone, `md:space-y-8`.
- Font: **system font stack** (see §10, Inter is declared but never loaded).

### 4.3 Page templates

Every page is built from one of these. The agent must pick a template, not invent a layout.

**T1: Seller shell (phone and desktop)**
```
PHONE (<1024)                       DESKTOP (≥1024)
┌───────────────────────────┐       ┌────────┬───────────────────────────┐
│ ▣ Shop switcher ▾    (👤) │       │ ▣ tk   │ Shop switcher ▾       (👤) │
├───────────────────────────┤       │        ├───────────────────────────┤
│ progress bar (when busy)  │       │ Home   │ progress bar (when busy)  │
│                           │       │ Shops  │                           │
│        <Outlet/>          │       │Products│        <Outlet/>          │
│                           │       │Account │                           │
├───────────────────────────┤       │ ...    │                           │
│ Home  Shops  Products More│       └────────┴───────────────────────────┘
└───────────────────────────┘
```
Bottom tab bar has **at most 5 items**. Today: Home, Shops, Products, More (Account, Help, Sign out). Orders (Phase 8) takes a tab with a **Pending count badge** (mobile tab bar is 4 columns: Home, Shops, Orders, More).

**T2: List page** (Shops, Products, later Orders)
```
Breadcrumb / back
Title                     [Primary action]
[ search ............ ] [Filters ▾]        ← filters in a bottom sheet on phones
count · active filter chips (tap ✕ to clear)
┌ card ┐ ┌ card ┐ ...                      ← 1 col phone, 2 sm, 3 lg
[ Load more ]  or  « Prev  Page 2 of 5  Next »
```

**T3: Detail page with tabs** (Shop, Product)
```
← Back   Breadcrumb
Title  [status badge]            [Save / primary]   ⋯ (overflow)
[ Overview | Products | Details | Visibility ]   ← horizontally scrollable on phones
 tab content, one task at a time
...
Danger zone (last)
(phone: sticky bottom bar with Save when a form is dirty)
```

**T4: Form page / drawer**
Single column. Labels above fields. Errors under fields and a summary at the top for long forms. Sticky bottom bar on phones: `[Primary]` full width above `[Cancel]`.

**T5: Storefront shop page**
```
┌───────────────────────────────┐
│ Shop name            🔍  ⤴    │  header (shop identity first)
├───────────────────────────────┤
│ Description (3 lines, Read more)
│ [contact / social links as large tappable buttons]
│ ⓘ closed-for-now banner (only when applicable)
│ [ search this shop ........ ]
│ chips: All · Category · Category  (only categories that have products)
│ N products                 ▦ ☰    Sort ▾
│ ┌────┐ ┌────┐                     2 columns on phones
│ │img │ │img │  title / price
│ └────┘ └────┘
│ [ Load more ]
├───────────────────────────────┤
│ Powered by Tokologue          │
└───────────────────────────────┘
```

**T6: Storefront product page**
```
← Shop name › Category            (breadcrumb)
[ image gallery, swipe on phones ]
Title
KES 1,200   (From KES 1,000 if variants differ)
Availability line
Options (variants)                [Phase 7: quantity + Add to order, sticky bar on phones]
Description
Shop identity block (name, link to shop)
More from this shop (a few products)
Note: Tokologue does not take payment or arrange delivery.
```

---

## 5. Component behaviour

Build once in `src/components/`; every screen reuses them. Each has a unit test (render, keyboard, states).

### 5.1 Buttons: the behaviour contract

**Variants:** `primary` (brand fill; **one per section**), `secondary` (outline), `tertiary` (text), `danger` (red; only for destructive confirms and the Danger zone).

**Element choice:** navigation → `<Link>` styled as a button. Action → `<button type="button">`. Form submit → `<button type="submit">` inside the `<form>`. **Never** `<div onClick>`, never `<a href="#">`.

**States (all required):**

| State | Behaviour |
|---|---|
| Default | Min height 44 px on phones, 40 px from `sm`. Label is a verb: "Publish shop", "Add product", "Save changes". |
| Pressed (`:active`) | Instant feedback: slight scale `active:scale-[0.98]` and darker fill. Must feel immediate on touch. |
| Hover | Only on hover-capable devices (`hoverOnlyWhenSupported`). |
| Focus-visible | Always a visible ring (`focus-visible:ring-2 ring-brand`). Never `outline-none` without a replacement. |
| Pending | Button is disabled-for-clicks, has `aria-busy="true"`, shows a small spinner and a progressive label ("Saving…", "Publishing…"). **Width stays stable** (reserve space) so the layout does not jump. |
| Disabled | Dimmed **and** a visible one-line reason next to or under it ("Publish this shop first to publish products"). Not a tooltip alone: phones have no hover. |
| Success | Pending ends, a toast confirms, and the UI reflects the new state. A button must never stay stuck disabled after success or error. |
| Error | Button re-enables, user input is kept, the error is shown (toast for action errors, inline for field errors) with Retry where possible. |

**Double-submit protection:** while pending, ignore further clicks. For critical actions (publish, accept, submit order) also hold a `useRef` lock like the existing `publicationLock` in `ShopList`. Phase 7 order submission is additionally **idempotent on the server** (PRD); the UI must send one idempotency key per attempt and reuse it on retry.

**Destructive actions** (delete shop, delete product, archive, close shop, reject order, cancel order):
1. Button is `danger` or `secondary`, never `primary`.
2. Opens **`ConfirmDialog`** that names the thing ("Delete 'Mama Zawadi Crafts'?") and says exactly what happens in plain words (taken from the PRD rule, e.g. "Hidden from customers. Existing orders keep their original product details.").
3. Confirm button repeats the action ("Delete shop"). **Initial focus is on Cancel.** Esc cancels.
4. Pending state while the request runs. Dialog stays open on error and shows the error.

**Button groups:** phone = stacked, full width, **primary on top**. `sm`+ = inline, right-aligned, secondary left of primary. More than 3 actions → keep the primary visible and move the rest into an overflow menu (⋯). Lifecycle status changes (unlist, close, reopen, return to draft) live in one **Visibility** control, not as a row of six buttons.

**Icon-only buttons:** `aria-label` required, 44×44 px hit area even if the icon is 20 px.

### 5.2 Forms

- Visible `<label>` for every field. Placeholders are hints, not labels. Mark **optional** fields "(optional)".
- Validate on blur and on submit; keep the user's input on error; focus the first invalid field on submit failure.
- Error text is specific and says how to fix it ("Enter a price of 0 or more", not "Invalid").
- Money: entered as KES, converted with the existing `money.ts` helpers (minor units). No floating-point.
- Enter submits. Esc closes dialogs. Autofocus only on dialogs, never on page load on phones (it pops the keyboard).
- **Dirty-form guard:** if a form has unsaved edits and the user navigates away, ask first (in-app confirm; `beforeunload` for tab close).
- Disable a field while its save is pending; do not disable the whole page.

### 5.3 Dialogs and drawers

- Use native `<dialog>` (`showModal()`) first: focus trap, Esc and top-layer for free, no dependency. (The blueprint says "shadcn/ui-compatible component approach": copy-in components are fine; adding Radix needs owner approval, see §14.)
- **ConfirmDialog**: centred card on `sm`+, bottom sheet on phones. **Drawer**: right panel on `lg`, full screen on phones. Both: restore focus to the trigger on close, lock body scroll, close on backdrop tap and Esc, `aria-labelledby`.
- Dialog content scrolls inside; the action row stays pinned.

### 5.4 Other components

| Component | Behaviour |
|---|---|
| `PageHeader` | Renders the **only `<h1>`**; breadcrumbs, one primary action, optional overflow. |
| `Tabs` | Route-based (`NavLink`), horizontally scrollable on phones, active tab has `aria-current="page"`. |
| `StatusBadge` | Text + colour (never colour alone). One central map for shop statuses (Draft, Published, Unlisted, Temporarily closed, Suspended, Deleted) and product statuses. |
| `EmptyState` | Icon, one-line explanation, one primary action. |
| `ErrorState` | Plain message, **Retry** button, never a raw error string. |
| `Skeleton` | Shapes that match the final layout (§6). |
| `Breadcrumbs` | From route; last item is text, not a link; on phones collapse to a single "← Back to X". |
| `FormField` | Wires `label`, hint, error, `aria-describedby`, `aria-invalid`. |
| Pagination | Phone: "Load more" or Prev/Next with a clear page indicator; page lives in the URL. |

---

## 6. The Tokologue loading system

The loading experience should feel like Tokologue and never like a blank screen. It has **five layers**, each used for a specific situation.

### 6.1 Layer 1: Boot splash (before any JavaScript)

Render the brand mark inside `#root` in `index.html` with inline CSS, so the user sees Tokologue instantly while the bundle downloads. React replaces it on mount. The auth-check screen (`LoadingScreen`) must render the **same** markup (`BrandLoader`) so there is no flash between them.

```html
<!-- index.html (inside <head>) -->
<style>
  .tk-boot{min-height:100dvh;display:grid;place-items:center;background:#f8f7f4}
  .tk-mark{width:48px;height:48px;border-radius:16px;background:#315c49;color:#fff;display:grid;place-items:center;
    font:700 22px/1 system-ui,sans-serif;animation:tk-pulse 1.4s ease-in-out infinite}
  @keyframes tk-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(.92);opacity:.7}}
  @media (prefers-reduced-motion:reduce){.tk-mark{animation:none}}
</style>
<!-- inside <body> -->
<div id="root"><div class="tk-boot" role="status" aria-label="Loading Tokologue"><span class="tk-mark" aria-hidden="true">t</span></div></div>
```

This reuses the existing brand mark (green rounded square with a white "t") and brand colours. Cost: about 0.6 KB.

### 6.2 Layer 2: `BrandLoader` (full-screen, rare)

Same visual as the splash, as a React component. Used **only** for the very first auth/session check and for lazy-loaded route chunks at the layout level. After the shell is on screen, never show a full-screen loader again.

### 6.3 Layer 3: Route progress bar (navigation and refetching)

A 2-px brand-coloured bar at the top of the content area. It appears when a navigation chunk is loading or TanStack Query is fetching, **only after 300 ms** (so quick loads show nothing), then slides and fades out.

```tsx
// RouteProgress.tsx (reference sketch)
import { useIsFetching } from '@tanstack/react-query'
import { useDelayedFlag } from '../../lib/useDelayedFlag'

export function RouteProgress() {
  const busy = useDelayedFlag(useIsFetching() > 0, { delay: 300, minDuration: 400 })
  return (
    <div aria-hidden="true" className={`pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden transition-opacity duration-200 ${busy ? 'opacity-100' : 'opacity-0'}`}>
      <div className="h-full w-1/3 animate-tk-slide bg-brand motion-reduce:animate-none" />
    </div>
  )
}
```

### 6.4 Layer 4: Skeletons (content areas)

Used for page and section loading **inside the shell**. Skeletons are shaped like the real content so nothing jumps when data arrives.

| Place | Skeleton |
|---|---|
| Shop cards / product grid | N cards with 4:3 image block + 2 text lines |
| List rows | avatar/thumb + 2 lines |
| Detail header | title bar + badge + button blocks |
| Forms | label + input blocks |
| Storefront product page | image block + title + price + 3 text lines |
| Order list [PHASE 8] | row with status chip + 2 lines |

Skeleton style: `bg-line` blocks with a gentle `animate-pulse` (disabled under reduced motion). **Do not use a spinner for page content.**

### 6.5 Layer 5: Inline and button loading

- Buttons: small spinner + progressive label (§5.1).
- Refetching with existing data on screen: keep the data (`placeholderData: keepPreviousData` for pagination and filters) and show only the progress bar. **Never blank a list that is being refreshed.**
- Images: reserved box in `bg-canvas`, image fades in on load (`opacity-0 → opacity-100`, 200 ms).

### 6.6 Timing rules (avoid flicker and false hope)

```ts
// lib/useDelayedFlag.ts (reference sketch)
// Returns true only if `active` stays true longer than `delay`, then holds true for at least `minDuration`.
```

| Rule | Value |
|---|---|
| Don't show any loader for operations faster than | **200 ms** (skeleton) / **300 ms** (progress bar) |
| Once a loader shows, keep it at least | **400 ms** (prevents flashing) |
| Slow-load notice | After **8 s** show a calm line "This is taking longer than usual…" beneath the skeleton |
| Give-up | After the query fails (retry already exhausted) show `ErrorState` with **Retry** |
| Reduced motion | Replace pulse/slide with a static or opacity-only state |

Add the keyframes (`tk-pulse`, `tk-slide`) and `animation` entries to `tailwind.config.js` under `theme.extend`. This adds animation, **not** colour changes.

---

## 7. The feedback system

### 7.1 Toasts that fade

A small, dependency-free `ToastProvider` mounted once in each layout. API: `const toast = useToast()` → `toast.success(msg)`, `toast.info(msg)`, `toast.error(msg, { retry })`.

| Property | Standard |
|---|---|
| Entrance | Fade in + 8 px slide, **150 ms** |
| Exit | Fade out, **200 ms** (state `leaving`, then remove) |
| Duration | Success **4 s**, Info **5 s**, Error **8 s** (errors also have a Dismiss ✕, and Retry when retry is possible) |
| Pause | Timer pauses on hover, focus and touch; resumes after |
| Dismiss | ✕ button (44 px hit area); Esc dismisses the focused toast |
| Stack | Max **3** visible; newest replaces the oldest; identical messages are merged |
| Position | **Phones:** top-centre, below the safe-area inset, 16 px side margins (clear of the keyboard, bottom tab bar and sticky action bars). **`lg`+:** bottom-right. |
| Announcements | Two always-mounted live regions: `role="status" aria-live="polite"` for success/info, `role="alert"` for errors |
| Reduced motion | Opacity-only fade, no slide |
| Content | One short sentence: what happened, and (for errors) what to do. No codes, no stack traces. |

```tsx
// ToastProvider.tsx (reference sketch; the agent writes it, with tests)
const DURATION = { success: 4000, info: 5000, error: 8000 } as const
const FADE_MS = 200, MAX_VISIBLE = 3
// state: { id, tone, message, leaving, retry? }[]
// push(): append, keep last MAX_VISIBLE, schedule dismiss(id) after DURATION[tone]
// dismiss(id): set leaving=true → after FADE_MS remove from state
// pause(id)/resume(id) on mouseenter/mouseleave/focus/blur/touchstart
```

### 7.2 Which feedback for which event

| Event | Feedback |
|---|---|
| Saved / published / copied / status changed | **Success toast** ("Shop published. Your 28-day free trial has started." only when the trial actually started) |
| Action failed (network, server) | **Error toast** + Retry; keep the user where they are |
| Field validation | **Inline** under the field; focus first invalid field |
| Whole-page problem (cannot load) | **ErrorState** with Retry in place of content |
| State the user must keep seeing (shop is Draft, shop closed, trial ending, offline) | **Banner** at the top of the content (not a toast) |
| Irreversible or consequential choice | **ConfirmDialog** |
| Copy to clipboard | Toast "Link copied"; if clipboard is blocked, select the text and say "Press and hold to copy" |
| Offline | Persistent banner "You're offline. Changes can't be saved until you reconnect." Actions that need the network are disabled with that reason |
| Session expired | Dialog "Your session ended. Sign in to continue." → `/auth` with return-to path; unsaved form data is not silently discarded |

**Do not** scatter green/red `<p>` messages inside cards. Existing inline lifecycle/publication/saved messages in `ShopList`, `ShopLookupForm`, product forms etc. are replaced by toasts (and banners for persistent states) when those screens are migrated.

**Optimistic updates:** only for low-risk toggles (e.g. a category's active switch). **Never** for publish, delete, order acceptance, stock changes or anything money- or stock-related.

---

## 8. Scenario catalogue

Format: **Scenario → what the user experiences → how to implement it.**
Tags: **[BUILT]** exists now (restructure for UX only). **[PHASE n]** not yet built: spec for later, **do not build early**.

### 8.1 Visitors and authentication

| Scenario | Experience | Implementation |
|---|---|---|
| First visit, signed out, opens the app root | Lands on sign-in (today). [PHASE 6] the root becomes the discovery directory (§14) | Keep `IndexRedirect` until Phase 6. Do not build a marketing landing page |
| Seller signs up [BUILT] | Short form; success message asks them to confirm email | Keep existing `SignUpForm`; confirmation screen shows the email and a "Back to sign in" button. 16 px inputs, correct `autocomplete="email"` / `new-password` |
| Seller signs in [BUILT] | Button shows "Signing in…"; errors are plain ("Email or password is incorrect") | Pending state on submit; no field clearing; password show/hide toggle (44 px) |
| Opens a protected deep link while signed out | Sent to sign-in, then returned to the page they wanted | Keep the existing `location.state.from` return-to behaviour; preserve path + search + hash |
| Signed-in user opens `/auth` | Goes straight to the workspace | Keep `AuthRoute` redirect |
| Session expires while working | Calm dialog, not a broken page; unsaved data not lost silently | Handle signed-out state from `AuthProvider`: show session dialog; on confirm navigate to `/auth` with `from` |
| App not configured | Plain notice (developer-facing) | Keep `ConfigurationNotice`, styled with the `BrandLoader` frame |
| Auth screen on a phone | Brand mark at top, form below | Show `TokologueMark` + name above the form on `<lg`; keep two-column layout on `lg` |
| Sign out [BUILT] | In the user menu (top bar on desktop, "More" on phone). Button "Signing out…" | Move `SignOutButton` into the user menu; never a lone button floating in an empty header |

### 8.2 Seller first-run and account

| Scenario | Experience | Implementation |
|---|---|---|
| New seller lands in workspace | Home shows a data-driven **"Next step"** card; no empty "—" tiles | Next step derived from real data: no shop → "Create your shop"; draft shop with no products → "Add your first product"; products but shop unpublished → "Publish your shop"; published → "Share your shop link" |
| Getting-started checklist [BUILT, hardcoded] | Becomes real progress | Make the existing 4 steps data-driven. Steps for unbuilt phases (inventory, receiving orders) show as "Coming soon" text, not links |
| Seller account auto-created [BUILT] | Seller never sees the word "account" unless they have more than one | Onboarding screen remains **recovery-only** (as in the plan), inside the shell |
| Seller has exactly one seller account | No account selectors anywhere | Hide every account `<select>`; show the business name once on the Account page |
| Seller has more than one account | Account selector appears **only on the Account page and where it changes what is shown (shop lists)** | Keep selector component but lift state into URL/context; one place of truth |
| Seller ID [BUILT] | Found on the Account page with a Copy button | Relocate `SellerIdCard` to `/workspace/account`; do not delete it |
| Trial status [BUILT] | Slim banner on Home when relevant ("12 days left in your free trial"); full detail on Account | Reuse `useSellerTrialStatus`. States: not started ("Starts when you publish your first shop"), active (days left), expired (plain next-step text; "this dashboard does not process payments" stays accurate) |
| Moderator opens the console | Extra "Moderation" item | Show only when `platform_role === 'platform_moderator'`; route guarded by `ModeratorRoute` |

### 8.3 Seller: shops

| Scenario | Experience | Implementation |
|---|---|---|
| Shops overview [BUILT] | Cards: name, status badge, shop link, one tap to open | `ShopsPage` grid (T2). Primary action "Create shop". Replace the single big `ShopList` panel |
| Create a shop [BUILT] | Drawer (phone: full screen) with name + description; created as **Draft** (PRD: creation does not publish) | Reuse `ShopCreationForm` in `Drawer`; on success toast "Shop created as a draft" and navigate to the new shop's Overview |
| Find a shop by its link [BUILT] | Secondary action on the Shops page, **not** on Home | Keep `ShopLookupForm`, relocate under "Find a shop by link" (overflow menu or small section). Label says "link", not "slug" |
| Shop Overview | Status, shop link with **Copy** and **Share**, product count, next step | Share uses `navigator.share` when available, else Copy (existing logic). Draft shows "Not public yet" |
| Edit name, description, social links [BUILT] | "Details" tab; sticky Save on phones | Reuse `ShopEditForm`; show hint "Changing the name does not change your shop link" (PRD) |
| Publish a draft [BUILT] | One prominent **Publish shop** button while Draft | `ConfirmDialog`: "Publishing makes this shop public." First-ever publish adds: "Your 28-day free trial starts now — it covers this shop." (Phase 10 replaces the earlier 30-day shared trial.) Success toast. Button locked while pending. Publishing a shop with no trial/paid coverage is blocked server-side; the error directs the seller to Billing |
| Unlist / Temporarily close / Reopen / Return to draft [BUILT] | One **Visibility** control on the Visibility tab with a plain-language line per state | Radio-style list of the allowed transitions from `lifecycleActions`; each shows what customers will see (Unlisted: "Not in search, link still works"; Closed: "Customers can browse but cannot place orders"). Confirm in `ConfirmDialog` |
| Delete a shop [BUILT] | Bottom **Danger zone** only | `ConfirmDialog` with the shop name; text based on current behaviour (disappears from lists and public lookup; record retained). No deletion from the main action row |
| Shop is Suspended (moderation) [BUILT] | Banner "This shop was suspended by Tokologue moderation", lifecycle actions hidden | Read-only banner; appeal flow is [PHASE 11]. Do not show Publish/Unlist |
| Switching shops | Top-bar switcher changes shop and keeps the **same section** | `useCurrentShop()` reads `:shopId`; fallback to last-used shop in `localStorage` (`tokologue.lastShopId`), then first shop; switching navigates to the equivalent URL of the other shop |
| Multiple shops | Each shop has its own products, status and link | Shop name always visible in the page header so sellers know which shop they are in |

### 8.4 Seller: products

| Scenario | Experience | Implementation |
|---|---|---|
| Product list [BUILT] | Header, search, status filter, sort, grid/list toggle, count | T2. State in URL. Filters in a bottom sheet on phones. Grid 1 col phone, 2 `sm`, 3 `lg` |
| Add a product [BUILT] | "Add product" opens a drawer with `ProductForm`; created as **Draft** | On success toast "Draft saved", navigate to the product page. Helper text "Customers can't see drafts" |
| Edit a product [BUILT] | Tabs: **Details · Photos · Options · Visibility**; sticky bar with title, status badge, Save | Split `ProductDetailPage` into the four tab components; dirty-form guard |
| Product images [BUILT] | Upload with per-file progress and errors; reorder; primary marker | Show allowed types and limits **exactly as configured in `imageFiles.ts`** (PRD defaults: up to 8 images, 5 MB, JPEG/PNG/WebP, flagged "to validate"). Per-file error list; never block the whole batch for one bad file. Reorder = up/down buttons (44 px) with drag as an enhancement |
| Variants [BUILT] | List with name, attributes, optional own price/stock/SKU; add/edit in a drawer | Reuse the existing variant form; show "Uses product price" when the variant has none |
| Categories [BUILT] | Platform category + shop categories managed from a **"Manage categories"** drawer | Remove the always-open `CategoryPanel` block; deleting a used category shows the existing "deactivate instead" guidance |
| Publish / hide / archive / delete [BUILT] | The four states are explained once, in plain words, on the Visibility tab | Publish disabled with visible reason when the shop is not Published (existing rule). Hidden, archived and deleted are **distinct** (PRD §5): each has its own description and confirm text. Delete text keeps "Historical order records keep their original product information" |
| No products yet | Empty state with "Add your first product" | `EmptyState` |
| Search/filter returns nothing | "No products match 'x'" + **Clear filters** | Filtered-empty state, not the empty state |
| Product load/save fails | Error toast with Retry; the form keeps its data | No raw error strings; use `getProductErrorMessage` |
| Price edited | Helper: "Applies to new orders only" | PRD: existing orders keep their submitted price |
| Product from another shop opened by URL | Neutral "Product not found" | RLS already blocks; the UI shows a not-found state, never a data leak |

### 8.5 Seller: inventory **[PHASE 5, spec only]**

| Scenario | Implementation |
|---|---|
| Choose tracked vs untracked | Per-product control with one-line plain explanation ("We keep count of stock" / "You manage availability yourself"), as in the PRD |
| Manual stock adjustment | Drawer with quantity change and a required short reason; success toast; entry appears in history |
| Stock history | Read-only timeline (append-only per the Blueprint): date, change, reason, source |
| Zero stock | Badge "Out of stock"; product stays visible to customers with ordering disabled (PRD) |
| Where it lives | Stock is a product/variant property: surface inside the Product page first. Add a separate "Inventory" navigation item only if the owner wants it (§14) |

### 8.6 Customer: shop browsing **[BUILT]**

| Scenario | Experience | Implementation |
|---|---|---|
| Opens a shared shop link on a phone (WhatsApp, Instagram, SMS, QR) | Page loads fast, the **shop's identity is first**, products are visible without scrolling far | `StorefrontLayout` + T5. Shop name, description (clamped), contact/social links as large buttons. No Tokologue seller chrome, no "Public shop URL" copy box |
| Shop is Published or Unlisted | Works normally (unlisted works by direct link per PRD) | No difference in the storefront UI |
| Shop is Temporarily closed | Products still browsable; banner "This shop isn't taking new orders right now" | Show only if the public data layer returns closed shops. If it does not, **do not change the database; record it in §14** |
| Shop is Draft, Suspended, Deleted or does not exist | Neutral "This shop isn't available" with no reason revealed | Existing unavailable state, restyled; no leak of why |
| Shop has no description | Section simply omitted | Remove "No shop description has been added." |
| Shop has no published products | "This shop is getting ready. Check back soon." + contact links | `EmptyState` |
| Search this shop's products | Search box + chips; results update as they type | URL `?q=`, 300 ms debounce, `keepPreviousData`, count line "12 products" |
| Filter by category | Chips for categories **that have products in this shop** | Derive from the shop's products or an existing RPC; do not list every platform category |
| Sort | "Sort" menu (newest, price low→high, price high→low, name) | Reuse `catalogueSortOptions` |
| Grid/list toggle | Optional small toggle; **default grid** (2 columns on phones) | Persist choice in `localStorage` (guarded) |
| Pagination | "Load more" (phone) or Prev/Next with page in URL | Keep PAGE_SIZE 24; focus moves to the first new item |
| Shares the shop | Share button (system share sheet) or Copy link | Existing logic, moved to a small header icon button |
| Slow or no network | Skeleton, then "taking longer than usual" after 8 s, then `ErrorState` with Retry | §6.6 |

### 8.7 Customer: product page **[BUILT]**

| Scenario | Experience | Implementation |
|---|---|---|
| Opens a product link | Photos, title, price, availability, options, description, **shop identity** | T6. Breadcrumb "Shop › Category › Product". Shop name links back to the shop |
| Several photos | Swipe on phones; thumbnails on desktop | Scroll-snap row, dots; keep existing alt text rules |
| No photo | Neutral placeholder | Keep placeholder icon; fixed aspect box |
| Product has options (variants) | Customer can **select** an option; the displayed price updates to the selection's price (or product price if none) | Replace the read-only list with a selectable group (44 px rows); keep "From KES x" on the shop grid |
| Product unavailable (hidden/archived/deleted/shop hidden) | Neutral "This product isn't available" + link to the shop | Existing not-found state, restyled |
| Out of stock [PHASE 5] | Visible with "Out of stock" and ordering disabled (PRD) | Badge + disabled order control with visible reason |
| More from this shop | A few more products under the main content | Reuse the shop catalogue query (limit 4–6). Skip if none |
| **How to buy before checkout exists** | Keep the **current meaning** of the page text: Tokologue does not take payment or arrange delivery; to buy, contact the shop. Show the **shop's existing contact links** (the same ones already on the shop page) under "Contact this shop" | This only relocates information that already exists. **No prefilled messages, no new "order" buttons, no new behaviour.** Owner confirms in §14 |
| Price clarity | Price is large, in KES, with "From" when options differ | Use `formatKes`; never format money by hand |

### 8.8 Customer: discovery **[BUILT — shop-first per Phase 8/9 corrections]**

| Scenario | Implementation |
|---|---|
| Central directory | Public page listing published, **listed** shops (Unlisted excluded per PRD); card = name, description snippet, product count. **Shop-first decision (corrections): no global cross-shop product feed, product-discovery tab, or global product search exists in the UI** — `useDiscoveryProducts` and the Products nav links were removed; legacy `?tab=products` URLs land on shop browsing. Direct product URLs, share links, and in-shop browsing/search are unchanged. (The `search_discovery_products` database RPC remains but has no frontend caller.) |
| Global product search | Removed (see above). Product search lives inside each shop |
| Out-of-stock results | Visible with ordering disabled (in-shop) |
| Wishlist for unavailable products | PRD says entries may exist but there are no customer accounts: **storage and UX to be decided by the owner (§14). Do not design or build it now** |
| No results | "No published shops match your search." + clear search |

### 8.9 Customer: cart and checkout **[PHASE 7]**

| Scenario | Experience | Implementation |
|---|---|---|
| Add to order | Product page shows quantity and chosen option, **Add to cart** | Cart icon in storefront header shows count; confirmation when cart contains another shop |
| Cart is single-shop (PRD) | One shop per cart | Cart is keyed by shop slug. Adding from a different shop asks to replace the existing cart (Replace / Keep). No silent discard. |
| Cart persists across refresh | Reopen later and the cart is still there | Local storage (guarded), keyed by shop; cleared only after confirmed successful order submission |
| Cart page | Items, quantity controls, remove, subtotal | Prices/availability revalidated at checkout; Tokologue does not process payments or arrange delivery |
| Checkout details | 1) Your details (name, WhatsApp number) 2) Fulfillment (delivery/collection based on shop config) + required delivery details → Review → Place order | No OTP/SMS/phone verification. WhatsApp number is required and normalized (Kenyan `07/01` and international formats). |
| WhatsApp number | Clear label and international-format guidance | Seller may use it to contact the customer about the order. Number is not public. Seller-initiated, manual WhatsApp only (no API/auto-send). |
| Delivery vs collection | Only methods enabled by the shop are shown | Delivery details required when delivery is selected. No delivery zones/fees invented. |
| Delivery fee | Delivery fee is not configured in Tokologue | Do not show delivery as free. Message: seller confirms any delivery charge before fulfillment. Collection has no invented fee. |
| Price or availability changed | Blocking message listing what changed; customer must **explicitly acknowledge updated prices** to continue | Backend is authoritative (`PRICE_CHANGED`); frontend shows updated prices and retries only after acknowledgement. Never silently accept changed prices. |
| Shop closed/expired/unavailable | Clear "not accepting orders" message; cart kept | Submit disabled/blocked with visible reason |
| Submit | Button locked while submitting, stable idempotency key per attempt | Network/timeout retry reuses same idempotency key; no duplicate order on retry. Cart cleared only after confirmed success. |
| Confirmation | In-session confirmation: order reference, shop, submitted summary, status Pending, plus the private tracking link (open/copy) | No public order-lookup endpoint and no anonymous PII lookup; the tracking token (returned once) is the only recovery path, kept for the tab session so refresh still works without any server-side lookup by reference. |

### 8.10 Customer: guest tracking **[PHASE 9, built on staging]**

| Scenario | Implementation |
|---|---|
| Open tracking link | `/track/:token` (no login): order reference, shop, status badge, item snapshots with prices/totals, fulfilment details, and a plain-language **status timeline** (actor shown as Seller / Customer / Tokologue). Built from immutable snapshots, so it works after catalogue edits |
| Checking for updates | No notifications exist; the query refetches on window focus (per-query override). No polling |
| Confirm receipt | Shown only when ready for collection / out for delivery; `ConfirmDialog` → order moves to Completed with a customer history entry. Repeating is idempotent. Never shown for other states |
| Request cancellation | Button (Pending/Accepted/Processing only) with optional reason in a confirmation dialog; states the seller decides and no stock moves until approval. While pending, the tracking page shows a "seller will review" banner and the seller's accept is blocked server-side |
| Report a problem | Issue form (category: not received / incorrect / missing / damaged / other + description ≤1000 chars) on every tracking page; idempotent submission, own prior reports listed with status. Seller-visible on the order page; never changes status/stock |
| Link revoked or invalid | One generic "This tracking link isn't valid" state for malformed, unknown, revoked or replaced tokens — no detail about whether an order exists. Malformed tokens never reach the backend |
| Privacy | Only this order's safe information (customer name shown; WhatsApp number, internal ids and token hashes never); no third-party resources; `referrer=no-referrer` document-wide so the token cannot leak via Referer |

### 8.11 Seller: orders **[PHASE 8, built on staging]**

| Scenario | Implementation |
|---|---|
| New orders arrive | No emails/SMS/WhatsApp (PRD). **Indicators only:** a pending-count badge on the Orders nav item (seller-wide count across all managed shops from `get_seller_order_counts_all`). No polling; counts refresh on navigation/invalidation |
| Orders list | Seller-wide (`/workspace/orders`, Phase 8/9 corrections): aggregates all managed shops with a Shop filter (All shops default; `?shop=` in URL), status chips with seller-wide counts, fulfilment filter, debounced search (reference/customer name/WhatsApp in any local or international form/product title), date range, pagination in URL (`status`, `fulfillment`, `q`, `from`, `to`, `page`, `shop`); card = reference, customer name, items, **shop name, customer WhatsApp**, total, status, time; pending banner. The shop-scoped list (`/workspace/shops/:shopId/orders`) remains as the in-shop contextual shortcut with the same filters minus the shop selector |
| Order page | Items (snapshot titles/variants/prices), customer details with seller-initiated **Message on WhatsApp** click-to-chat, fulfilment/delivery details, totals (delivery fee `0` shows "To be confirmed by seller"; collection shows "Not applicable"), status history timeline (timestamp + actor) |
| Accept | `ConfirmDialog` stating tracked stock will be deducted; all-or-nothing. If a tracked item is short, the structured error (product/variant, requested, available) is shown **in the dialog** and nothing was accepted |
| Reject | Dialog with **required reason** in the note field (Phase 8 implementation; server also requires it) |
| Progress | One next-step button at a time (Start processing → Ready for collection / Out for delivery → Mark completed) |
| Cancellation requested by customer | Customer can now self-request via the tracking link (Phase 9) or the seller records it after contact; banner on the order with Approve / Reject request; **acceptance is blocked server-side** until resolved |
| Seller cancels | **Cancel on behalf of customer** (Phase 8/9 corrections): distinct danger action with confirmation dialog and **required reason (≤500 chars)**; available from pending, accepted, processing, and ready/out states; restores previously deducted stock exactly once, writes one seller-actor history row; no new status. While a customer cancellation request is pending, only **Approve cancellation request** (single direct resolution) and **Reject cancellation request** (returns to pre-request status, no restoration) are shown — no duplicate direct-cancel. Recording a request is **Record customer cancellation request** (pauses only, does not cancel) |
| Tracking link | **Phase 9 card on the order page:** shows active/inactive state (created/revoked times, links issued), Generate / Reissue / Revoke behind confirmation dialogs; a newly issued link is shown once in the card with a Copy button (raw token lives only in that local state — never in query cache or list/detail data). Reissue immediately invalidates the previous link. The seller shares it manually (e.g. WhatsApp); nothing is auto-sent |
| Issue reports | The **Customer issue reports** section is always rendered on the order page (empty state included): category, description, date/time, and status per report, with Mark reviewed / Mark resolved actions and an optional seller note (≤500 chars) that the customer sees on their tracking page. Copy states reports are allegations |
| Delivery fee | As §8.9: never presented as free (see Order page row) |

### 8.12 Complaints and moderation

| Scenario | Experience | Implementation |
|---|---|---|
| Moderation page [BUILT] | Moderators list shops with Suspend / Restore, optional reason | Move into `SellerLayout`; confirm via dialog; success toast |
| Customer complaint [PHASE 11] | Submitted from an order reference or tracking link (no account) | Short form, evidence upload per Blueprint; copy says complaints are reviewed, not that the shop is guilty |
| Public trust information [PHASE 11] | Distinguish substantiated incidents, resolved disputes and dismissed complaints | **Never show raw complaint counts**; no private customer details |

### 8.13 System-level scenarios (apply everywhere)

| Scenario | Experience | Implementation |
|---|---|---|
| Initial load | Brand splash → app | §6.1–6.2 |
| Navigation between pages | No reload, no blank, progress bar only if slow | `<Link>`, lazy routes with `Suspense` fallback inside the shell |
| Deep link / refresh | Page loads correctly | Router `basename`, `404.html` fallback (kept) |
| Back/forward | Goes to the previous screen, filters restored | State in URL; `replace` only after create/delete/filter changes |
| Unknown URL | Friendly not-found with a link home | `NotFoundPage` |
| Not allowed (e.g. non-moderator on moderation) | "You don't have access to this page" + link home | Reuse a `Forbidden` state |
| Offline / flaky network | Banner + disabled network actions with reasons; Retry on errors | `navigator.onLine` + `online/offline` events |
| Double tap on a button | One request only | §5.1 |
| Unsaved changes | Ask before leaving | §5.2 |
| Concurrent edit (another tab changed the row) | "This was changed elsewhere. Reload to see the latest." | Surface the server's conflict/not-found error with a Reload action; never overwrite silently |
| Image upload failure | Per-file error, others continue | §8.4 |
| Rate limited or server error | "Something went wrong. Try again in a moment." + Retry | Map errors in existing `*Errors.ts` helpers; no raw messages |
| Very long names/URLs | Truncate, never break the layout | `min-w-0 truncate` / `line-clamp` |
| Slow device | No layout shift, no heavy animation | §10 |
| Language | English today | Keep all UI strings in `copy.ts` so another language can be added later without a rewrite (do not translate now) |

---

## 9. Data-fetching behaviour (TanStack Query)

Current defaults (`main.tsx`): `retry: 1`, `refetchOnWindowFocus: false`, `staleTime: 30 s`.

| Topic | Standard |
|---|---|
| Cache survives navigation | Because navigation is client-side now, cached lists show instantly on return, then revalidate quietly |
| Pagination / filters | `placeholderData: keepPreviousData`; never blank the list while changing page or filter |
| Prefetch | On hover/focus **and touchstart** of a product or shop link, `prefetchQuery` its data. Small and cheap; makes taps feel instant |
| Retry | 1 retry for reads (current). Do **not** auto-retry mutations. Offer manual Retry |
| Window focus refetch | Keep **off** by default. Phase 8 pending badge refreshes on navigation and after order mutations (invalidation), without enabling focus refetch globally. Customer tracking page [PHASE 9] may enable it (no push notifications exist) |
| Invalidation | After a mutation, invalidate only the affected keys (the shop's products, the shop list), not everything |
| Errors | Always mapped through the existing `getShopErrorMessage` / `getProductErrorMessage` style helpers; shown as `ErrorState` or toast |
| Signed image URLs | Cache per path; do not re-sign on every render; request only for visible items |
| Loading flags | Use `isPending` for first load (skeleton), `isFetching` for background (progress bar) |

---

## 10. Light-weight rules and budgets

**Measured baseline (committed `dist/`):** one JavaScript file of **675 KB raw / ~187 KB gzip** and **21 KB CSS / ~5 KB gzip**. Everything (seller console, storefront, auth, Supabase client) is in a single bundle, so a customer opening a shop link downloads the whole seller console. Re-measure with the commands in §12.

| Rule | Standard |
|---|---|
| Route-level code splitting | `React.lazy` for the seller console group, each large page, and the storefront group. Storefront must not import seller code |
| Budgets (targets to measure against) | **Storefront entry ≤ 150 KB gzip. Seller shell ≤ 170 KB gzip.** Each lazy route chunk **≤ 40 KB gzip**. CSS **≤ 10 KB gzip** |
| Vendor chunking | In `vite.config.ts` use `build.rollupOptions.output.manualChunks` to split `react`/`react-dom`, `@supabase/supabase-js`, `@tanstack/react-query`, `react-router-dom` into stable, cacheable chunks |
| Dependencies | **No new runtime dependency without owner approval.** No animation libraries, no date libraries (use `Intl`), no UI kit. Toast, dialog, drawer, tabs, skeleton are local, small components |
| Icons | Named imports from `lucide-react` only (tree-shaken); avoid importing icons into shared barrels |
| Fonts | `index.css` and `tailwind.config.js` name **Inter**, but it is never loaded, so users already get system fonts. **Standardise on the system font stack** (remove Inter from the declarations) rather than adding a web font. If the owner later wants Inter: self-host a Latin subset in WOFF2 with `font-display: swap` and `preload`; never a third-party font CDN |
| Animations | CSS transforms and opacity only; no layout-animating properties; honour `prefers-reduced-motion` |
| Images | Aspect box + `loading="lazy"` + `decoding="async"`; first image `fetchpriority="high"`; grid images use the primary image only; thumbnails rather than full-size where the data layer allows. Optional (owner decision §14): downscale large uploads in the browser before upload |
| First paint | Boot splash inline in `index.html` (§6.1); `theme-color` kept; no render-blocking third-party scripts |
| Lists | Paginate (24); never fetch unbounded lists; no virtualization library needed at this size |
| Re-renders | Keep page-level state local; do not copy server data into React state (it already lives in TanStack Query) |
| Core Web Vitals targets (mid-range phone, 4G, storefront) | **LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1.** Lighthouse mobile: Performance ≥ 90, Accessibility ≥ 95 |

---

## 11. Accessibility, language and copy

**Accessibility (target WCAG 2.2 AA)**
- Landmarks: `<header>`, `<nav aria-label="Main">`, one `<main id="main">`, `<footer>`; a "Skip to content" link.
- On every route change: scroll to top, move focus to the page `<h1>` (or `<main tabIndex={-1}>`), and set `document.title` to `Page · Shop · Tokologue`.
- Visible focus on every control. Dialogs trap focus, close with Esc, return focus to the trigger.
- Status never by colour alone (badges include text).
- Toasts use live regions (§7.1). Images have meaningful `alt`, or `alt=""` if decorative.
- Respect `prefers-reduced-motion`.
- Touch targets ≥ 44 px; text contrast AA. This does not require changing the palette: verify, report any failure, do not recolour without approval.

**Words to use** (put in `src/lib/copy.ts`)

| Do not show | Show |
|---|---|
| "Shop slug (not public)" | "Shop link (not live yet)" |
| "Seller account" (single account) | omit |
| "Deleted. Its record is retained for audit." | "Removed from your shops and from customers' view." (keep audit detail in Help/Terms, not in the main flow) |
| "Unlisted" | "Unlisted: hidden from search, link still works" |
| "Temporarily closed" | "Temporarily closed: customers can browse but can't order" |
| "Starter UI", "not yet active", "Initial development workspace" | remove |
| "Find existing shop by slug" | "Find a shop by its link" |
| Raw error text | A plain sentence + what to do |

**Tone:** short, calm, friendly. Sentence case. Say what will happen *before* the click. Money as `KES 1,200` via `formatKes`. Dates via `Intl.DateTimeFormat` in the user's locale (existing pattern). Never imply Tokologue takes payment, delivers goods, or sends notifications.

---

## 12. Commands

### 12.1 Quality gate (before every commit)
```bash
npm run typecheck      # tsc -b
npm run lint           # eslint .
npm run test           # vitest run
npm run build          # tsc -b && vite build && 404 postbuild
npm run check          # all of the above; must pass
```
Targeted:
```bash
npx vitest run src/features/shops            # one folder
npx vitest run src/components                # shared components
npx vitest --watch                           # watch mode
npm run dev                                  # local
npm run preview                              # production build locally (port 4173)
```

### 12.2 Structural verification (run after each task; expected result in the comment)
```bash
# 1. No internal raw anchors built from BASE_URL  → no output
grep -rnE 'href=\{`?\$?\{?import\.meta\.env\.BASE_URL' src --include=*.tsx | grep -v '\.test\.'

# 2. No dead links  → no output
grep -rn 'href="#"' src --include=*.tsx | grep -v '\.test\.'

# 3. Pages must not define their own full-screen wrapper  → no output (layouts excluded)
grep -rnE 'min-h-screen|min-h-dvh' src --include=*.tsx | grep -v -E 'layouts/|BrandLoader|\.test\.'

# 4. No developer wording in UI  → no output
grep -rniE 'starter ui|not yet active|initial development workspace|slug \(not public\)|Starter account' src --include=*.tsx | grep -v '\.test\.'

# 5. No "Customers" navigation item (PRD: no customer accounts)  → no output
grep -rn "label: 'Customers'" src --include=*.tsx

# 6. Inputs are 16px on phones  → at least one match in the shared input class
grep -n "text-base" src/features/auth/styles.ts

# 7. Buttons are never bare divs  → no output
grep -rnE '<div[^>]*onClick' src --include=*.tsx | grep -v '\.test\.'

# 8. File size guard (anything over 300 lines must be split)
find src -name '*.tsx' ! -name '*.test.tsx' -exec wc -l {} + | sort -n | tail -10

# 9. Runtime dependencies (compare with the approved list below)
node -e "console.log(Object.keys(require('./package.json').dependencies).sort().join('\n'))"
```
Approved runtime dependencies today: `@supabase/supabase-js`, `@tanstack/react-query`, `lucide-react`, `react`, `react-dom`, `react-router-dom`.

### 12.3 Bundle size check (budgets in §10)
```bash
npm run build
ls -l dist/assets
for f in dist/assets/*.js dist/assets/*.css; do printf "%s  gzip: " "$f"; gzip -c "$f" | wc -c; done
# optional visual map (runs without installing):
npx vite-bundle-visualizer
```

### 12.4 Performance and accessibility audit (storefront and seller shell)
```bash
npm run build && npm run preview &          # serves http://localhost:4173
npx lighthouse http://localhost:4173/ --preset=perf --form-factor=mobile --view
```
Use Chrome DevTools: device toolbar (360×740 and 390×844), Network → **Fast 3G**, CPU **4× slowdown**.

### 12.5 Manual verification script
1. Click every nav item: Network tab shows **no document reload**; the shell stays.
2. Refresh on a deep link (`/workspace/shops/<id>/products`, `/shop/<slug>`): page loads correctly.
3. Back/forward through a filter → page → product flow: state restored.
4. 360 px: no horizontal scroll; bottom tab bar visible; every action reachable one-handed.
5. Tap each button quickly twice: only one request fires; label shows progress.
6. Trigger a failure (stop the network): error toast with Retry; form data kept.
7. Keyboard only: Tab through a page; open and close a dialog with Esc; focus returns.
8. Throttle to Fast 3G: boot splash then skeletons; no blank screen at any point.
9. System setting "reduce motion": no pulsing or sliding, only simple fades.
10. Toasts: appear, fade out on their own, pause when hovered/touched, errors persist longer.

### 12.6 Optional tooling (ask before adding; dev-only)
```bash
npm i -D vitest-axe              # automated accessibility checks inside unit tests
npm i -D @playwright/test && npx playwright install chromium   # end-to-end flows
```

---

## 13. Definition of Done, anti-patterns, review checklist

### Definition of Done (every task)
- [ ] `npm run check` passes
- [ ] Relevant greps in §12.2 return the expected result
- [ ] Verified at **360 px and 1280 px**; keyboard-only pass
- [ ] Uses page templates T1–T6 and shared components; no one-off layouts
- [ ] Every data view has loading (skeleton), empty, error, filtered-empty and success states
- [ ] Every button follows §5.1 (type, 44 px, pending, disabled-with-reason, no double submit)
- [ ] Feedback uses toasts/banners/dialogs per §7.2; no scattered inline success/error paragraphs
- [ ] No file over 300 lines introduced; no copy-pasted blocks
- [ ] No new runtime dependency; no colour/palette changes; no new product behaviour
- [ ] Existing tests kept or ported (never deleted to pass a build); new tests added
- [ ] Bundle size within §10 (or the regression is reported and justified)
- [ ] Agent report delivered in the format in the Kilo brief

### Anti-patterns (reject on sight)
1. `<a href={BASE_URL + '…'}>` for in-app navigation.
2. `href="#"` or any control that does nothing.
3. A page that renders its own sidebar, header, `<main>` or `min-h-screen`.
4. Account / shop context stored in local `useState` instead of the URL.
5. Inline Confirm/Cancel blocks inside cards instead of a dialog.
6. Green/red text messages scattered inside panels instead of toasts/banners.
7. Full-screen "Loading…" after the first session check.
8. More than one primary button per section; six buttons of equal weight in a row.
9. Disabled buttons with no visible reason.
10. Seller tools (copy-URL box, slug, IDs) visible to customers.
11. Everything-in-one-scroll pages instead of tabs, drawers and sections.
12. Placeholder or developer wording visible to users.
13. A "Customers" menu, customer logins, customer lists or anything implying customer accounts.
14. Copy implying Tokologue takes payment, delivers, or sends order notifications.
15. Hardcoded counts, fake data, hardcoded active nav state.
16. Inputs under 16 px on phones; targets under 44 px.
17. `min-h-screen`/`100vh` for full-height layouts.
18. New dependencies, animation libraries, web fonts or heavy images without approval.
19. Building a [PHASE n] screen before that phase starts.
20. Inventing product behaviour not in the PRD.

### Pull-request review questions
- Does it add navigation? Is it in the shared shell, active state automatic, phone version included?
- Does a shared component already exist? Is it used?
- Does any text expose internal terms or promise something the PRD forbids?
- Was it checked at 360 px, with keyboard, and on a throttled network?
- Did the bundle grow? By how much?
- Is any product behaviour new? If yes, where in the PRD is it?

---

## 14. Open decisions for the product owner

The agent must **not** decide these. It keeps working to the stated interim and flags the question.

| # | Question | Interim in this standard |
|---|---|---|
| 1 | What should the customer product page show **before** checkout exists (Phase 7)? | Keep the current meaning of the page text and show the shop's existing contact links under "Contact this shop". No prefilled messages. No order buttons |
| 2 | What should the signed-out root (`/`) be before and after discovery (Phase 6)? | Keep redirect to `/auth` until Phase 6; the directory then takes over `/` or `/discover` |
| 3 | Wishlist for customers without accounts (PRD allows entries; no accounts exist): where is it stored and how is it shown? | Not designed, not built |
| 4 | Delivery-fee presentation and whether seller quoting is supported (PRD open decision) | Follow PRD §7 wording: show fee separately from subtotal, or "agreed separately" |
| 5 | WhatsApp/phone number format | `type="tel"`; accept Kenyan local and international formats; normalize server-side; no OTP provider |
| 6 | Does the public data layer expose Temporarily closed shops to customers? | If not, show nothing special; do not change the database from a front-end task |
| 7 | Add Radix primitives (shadcn-style) for dialogs/menus, or keep native `<dialog>` and local components? | Native and local (lighter) |
| 8 | Downscale large images in the browser before upload? | Not done; consider after measuring real upload sizes |
| 9 | Keep Inventory as part of the Product page or add a separate nav item (Phase 5)? | Inside the Product page first |
| 10 | Another language alongside English? | English only; all strings in `copy.ts` for easy extension later |
| 11 | Is "Seller ID" something sellers actively use (support, lookup)? | Kept, relocated to the Account page |

---

## 15. Changelog

| Date | Change |
|---|---|
| 2026-12-10 | Rewritten against the PRD. Removed items that were not in the PRD (WhatsApp ordering button, "Report this shop", marketing landing page, "Customers" navigation). Added Tokologue loading system, fading toasts, full scenario catalogue, mobile-first system, performance budgets measured from the current build |
