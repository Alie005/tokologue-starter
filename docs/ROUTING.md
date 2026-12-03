# Tokologue — Frontend Routing (Phase 2, T4)

## Router
- Single `BrowserRouter` in `src/main.tsx` with `basename={import.meta.env.BASE_URL}` (preserves the Vite/GitHub Pages base, e.g. `/tokologue-starter/`).
- Routes are defined in `src/App.tsx`:
  - `/` → `IndexRedirect` (signed-in → `/workspace`, otherwise → `/auth`).
  - `/auth` → `AuthRoute` → `AuthScreen` (sign-in / sign-up).
  - `/workspace` → `ProtectedRoute` → `SellerWorkspace` (dashboard).
  - `*` → redirect to `/`.

## Guards
- `ProtectedRoute`: `loading` → loader, `unconfigured` → configuration notice, not signed-in → `Navigate` to `/auth` preserving `pathname + search + hash` in `location.state.from`, else renders the workspace.
- `AuthRoute`: `loading` → loader, `unconfigured` → configuration notice, signed-in → redirect to the saved `from` (or `/workspace`; never back to `/auth`, preventing loops), else renders the auth screen.
- Loading/unconfigured are handled identically on every route (including unknown routes), so protected content is never shown prematurely.

## GitHub Pages SPA fallback
- `scripts/postbuild-404.mjs` copies `dist/index.html` → `dist/404.html` after `vite build` (wired into `npm run build`).
- GitHub Pages serves `404.html` for unknown paths, so deep links and refreshes (e.g. `/tokologue-starter/workspace`) load the app; `basename` + Vite `base` keep asset URLs under the sub-path.
- The existing GitHub Actions workflow is unchanged (it builds `dist`, which now includes `404.html`).

## Notes
- No customer-facing storefront routes yet.
- The bundle includes `react-router-dom`; a future optimisation could code-split routes if the chunk size becomes a concern.