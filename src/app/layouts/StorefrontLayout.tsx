import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Store } from 'lucide-react'
import { useAuth } from '../../features/auth/auth-context'

function discoveryLinkClass(isActive: boolean): string {
  return `inline-flex min-h-11 items-center rounded-full px-3.5 py-2 text-sm font-semibold transition sm:px-4 ${
    isActive
      ? 'bg-brand text-white shadow-soft'
      : 'text-ink hover:bg-canvas hover:text-brand-dark'
  }`
}

export function StorefrontLayout() {
  const { status } = useAuth()
  const location = useLocation()
  const isDiscoverPath = location.pathname === '/discover'
  const isShopsTab = isDiscoverPath && new URLSearchParams(location.search).get('tab') === 'shops'
  const isSignedIn = status === 'signed-in'

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 md:px-9">
          <Link to="/discover" className="inline-flex min-h-11 items-center gap-2 text-base font-bold tracking-tight text-ink">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-brand text-white" aria-hidden="true">
              <Store size={16} />
            </span>
            Tokologue
          </Link>

          <nav aria-label="Customer" className="order-3 flex w-full items-center gap-1 sm:order-none sm:ml-4 sm:w-auto">
            <NavLink
              to="/discover?tab=products"
              aria-current={isDiscoverPath && !isShopsTab ? 'page' : undefined}
              className={discoveryLinkClass(isDiscoverPath && !isShopsTab)}
            >
              Products
            </NavLink>
            <NavLink
              to="/discover?tab=shops"
              aria-current={isShopsTab ? 'page' : undefined}
              className={discoveryLinkClass(isShopsTab)}
            >
              Shops
            </NavLink>
          </nav>

          <div className="ml-auto">
            {isSignedIn ? (
              <Link
                to="/workspace"
                className="inline-flex min-h-11 items-center rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:bg-canvas"
              >
                Seller workspace
              </Link>
            ) : (
              <Link
                to="/auth"
                className="inline-flex min-h-11 items-center rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold text-ink transition hover:bg-canvas"
              >
                Seller sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl px-5 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] outline-none md:px-9 md:py-10"
      >
        <Outlet />
      </main>

      <footer className="border-t border-line bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-5 py-6 text-sm text-muted md:flex-row md:items-center md:justify-between md:px-9">
          <p className="max-w-xl leading-6">
            Tokologue connects customers directly with sellers. We do not process payments or arrange delivery.
          </p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-1">
            <Link to="/discover?tab=products" className="font-semibold text-brand-dark hover:underline">Products</Link>
            <Link to="/discover?tab=shops" className="font-semibold text-brand-dark hover:underline">Shops</Link>
            <Link to={isSignedIn ? '/workspace' : '/auth'} className="font-semibold text-brand-dark hover:underline">
              {isSignedIn ? 'Seller workspace' : 'Seller sign in'}
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
