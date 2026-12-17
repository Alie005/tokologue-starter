import { useState } from 'react'
import { Bell, ClipboardList, CreditCard, Home, MoreHorizontal, Store, TrendingUp, UserRound } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { TokologueMark } from '../../components/brand/TokologueMark'
import { Drawer } from '../../components/ui/Drawer'
import { useAuth } from '../../features/auth/auth-context'
import { SignOutButton } from '../../features/auth/SignOutButton'
import { useSellerAccounts } from '../../features/shops/useSellerAccounts'
import { useSellerOrderCountsAll } from '../../features/orders/useSellerOrders'
import { useNotificationFeed } from '../../features/subscriptions/useNotifications'

interface NavItem {
  label: string
  mobileLabel?: string
  href: string
  icon: typeof Home
  end?: boolean
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Home', href: '/workspace', icon: Home, end: true },
  { label: 'Shops', href: '/workspace/shops', icon: Store },
  { label: 'Pending Orders', mobileLabel: 'Orders', href: '/workspace/orders', icon: ClipboardList },
  { label: 'Billing', href: '/workspace/billing', icon: CreditCard },
  { label: 'Sales', href: '/workspace/sales', icon: TrendingUp },
  { label: 'Notifications', href: '/workspace/notifications', icon: Bell },
]

// Mobile bottom tabs: Home stays reachable via the header logo (and the
// desktop sidebar) so Sales and Notifications fit without crowding.
const MOBILE_NAV_ITEMS: NavItem[] = NAV_ITEMS.filter((item) => item.href !== '/workspace')

function titleForRoute(pathname: string): string {
  if (pathname === '/workspace/orders' || pathname.endsWith('/orders')) return 'Orders'
  if (pathname.includes('/orders/')) return 'Order details'
  if (pathname === '/workspace/shops') return 'Shops'
  if (pathname.startsWith('/workspace/shops/')) return 'Shop'
  if (pathname.startsWith('/workspace/products')) return 'Products'
  if (pathname === '/workspace/account') return 'Account'
  if (pathname === '/workspace/billing') return 'Billing'
  if (pathname === '/workspace/sales') return 'Sales records'
  if (pathname === '/workspace/notifications') return 'Notifications'
  if (pathname === '/workspace/moderation') return 'Shop moderation'
  return 'Workspace overview'
}

function navClassName({ isActive }: { isActive: boolean }): string {
  return `flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
    isActive ? 'bg-brand-soft text-brand-dark' : 'text-muted hover:bg-canvas hover:text-ink'
  }`
}

export function SellerLayout() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const { data: sellerAccounts = [] } = useSellerAccounts()
  const { data: orderCounts } = useSellerOrderCountsAll(null)
  const pendingOrderCount = orderCounts?.pending ?? 0
  const primaryAccountForFeed = sellerAccounts[0] ?? null
  const { data: notificationFeed } = useNotificationFeed(primaryAccountForFeed?.id ?? '')
  const activeNotificationCount = (notificationFeed ?? []).filter((item) => !item.isResolved).length
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const primaryAccount = sellerAccounts[0] ?? null
  const pageTitle = titleForRoute(pathname)

  const menuContent = (
    <div className="space-y-6">
      <section aria-label="Signed in">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">Signed in as</p>
        <p className="mt-1 truncate text-sm font-medium text-ink">{user?.email ?? 'Signed-in seller'}</p>
        {primaryAccount ? (
          <p className="mt-1 text-sm text-muted">
            Business account: <span className="font-medium text-ink">{primaryAccount.name}</span>
          </p>
        ) : null}
      </section>
      <nav aria-label="Account menu">
        <NavLink to="/workspace/account" onClick={() => setIsMenuOpen(false)} className={navClassName}>
          <UserRound size={18} strokeWidth={1.8} aria-hidden="true" /> Manage account
        </NavLink>
        <NavLink to="/workspace/billing" onClick={() => setIsMenuOpen(false)} className={navClassName}>
          <CreditCard size={18} strokeWidth={1.8} aria-hidden="true" /> Billing and plans
        </NavLink>
        <NavLink to="/workspace/sales" onClick={() => setIsMenuOpen(false)} className={navClassName}>
          <ClipboardList size={18} strokeWidth={1.8} aria-hidden="true" /> Sales records
        </NavLink>
        <NavLink to="/workspace/notifications" onClick={() => setIsMenuOpen(false)} className={navClassName}>
          <Bell size={18} strokeWidth={1.8} aria-hidden="true" /> Notifications
        </NavLink>
      </nav>
      <SignOutButton />
    </div>
  )

  return (
    <div className="flex h-dvh flex-col bg-canvas text-ink lg:block lg:h-auto lg:min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 border-r border-line bg-white px-5 py-6 lg:flex lg:flex-col">
        <Link to="/workspace" className="mb-10 flex items-center gap-3 px-2" aria-label="Tokologue seller home">
          <TokologueMark />
          <span>
            <span className="block text-lg font-semibold tracking-tight">tokologue</span>
            <span className="block text-xs text-muted">Seller workspace</span>
          </span>
        </Link>

        <p className="mb-3 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">Workspace</p>
        <nav className="space-y-1" aria-label="Seller workspace">
          {NAV_ITEMS.map(({ label, href, icon: Icon, end }) => (
            <NavLink key={label} to={href} end={end} className={navClassName}>
              <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
              {label}
              {href === '/workspace/orders' && pendingOrderCount > 0 ? (
                <span
                  className="ml-auto inline-flex min-w-6 items-center justify-center rounded-full bg-red-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white"
                  aria-label={`${pendingOrderCount} pending orders`}
                >
                  {pendingOrderCount}
                </span>
              ) : null}
              {href === '/workspace/notifications' && activeNotificationCount > 0 ? (
                <>
                  <span
                    className="ml-auto h-2.5 w-2.5 rounded-full bg-red-600"
                    aria-hidden="true"
                  />
                  <span className="sr-only">({activeNotificationCount} active)</span>
                </>
              ) : null}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto border-t border-line px-3 pt-4">
          <p className="truncate text-sm font-medium text-ink">{user?.email ?? 'Seller'}</p>
          {primaryAccount ? (
            <p className="truncate text-xs text-muted">{primaryAccount.name}</p>
          ) : null}
        </div>
      </aside>

      <div className="flex min-h-0 flex-1 flex-col lg:block lg:pl-64">
        <header className="relative z-10 flex min-h-[72px] shrink-0 items-center justify-between gap-3 border-b border-line bg-white/90 px-5 py-3 backdrop-blur md:px-9 lg:sticky lg:top-0">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Link to="/workspace" aria-label="Tokologue seller home" className="lg:hidden">
              <TokologueMark size="sm" />
            </Link>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{pageTitle}</p>
              <p className="hidden text-xs text-muted sm:block">Your business, organised.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsMenuOpen(true)}
            aria-label="Open account menu"
            aria-haspopup="dialog"
            aria-expanded={isMenuOpen}
            className="hidden min-h-11 shrink-0 items-center gap-2 rounded-xl border border-line bg-white px-3 text-sm font-medium text-ink transition-colors hover:border-brand hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand active:bg-brand-soft/70 aria-expanded:bg-brand-soft lg:inline-flex"
          >
            <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-soft text-brand-dark" aria-hidden="true">
              <UserRound size={18} strokeWidth={1.8} />
            </span>
            Account
          </button>
        </header>

        <main tabIndex={-1} className="mx-auto min-h-0 w-full max-w-7xl flex-1 overflow-y-auto px-5 py-8 outline-none [scrollbar-gutter:stable] md:px-9 md:py-10 lg:overflow-visible">
          <Outlet />
        </main>
      </div>

      <nav aria-label="Seller" className="relative z-20 shrink-0 border-t border-line bg-white/95 backdrop-blur lg:hidden">
        <div className="grid grid-cols-6 pb-[env(safe-area-inset-bottom)]">
          {MOBILE_NAV_ITEMS.map(({ label, mobileLabel, href, icon: Icon, end }) => (
            <NavLink
              key={label}
              to={href}
              end={end}
              className={({ isActive }) =>
                `flex min-h-14 flex-col items-center justify-center gap-1 px-0.5 text-center text-[11px] font-medium leading-tight ${
                  isActive ? 'text-brand-dark' : 'text-muted'
                }`
              }
            >
              <span className="relative">
                <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
                {href === '/workspace/orders' && pendingOrderCount > 0 ? (
                  <span
                    className="absolute -right-3 -top-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-4 text-white"
                    aria-label={`${pendingOrderCount} pending orders`}
                  >
                    {pendingOrderCount}
                  </span>
                ) : null}
                {href === '/workspace/notifications' && activeNotificationCount > 0 ? (
                  <>
                    <span className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full bg-red-600" aria-hidden="true" />
                    <span className="sr-only">({activeNotificationCount} active)</span>
                  </>
                ) : null}
              </span>
              {mobileLabel ?? label}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setIsMenuOpen(true)}
            aria-label="Open account menu"
            aria-haspopup="dialog"
            aria-expanded={isMenuOpen}
            className="flex min-h-14 flex-col items-center justify-center gap-1 px-0.5 text-center text-[11px] font-medium leading-tight text-muted"
          >
            <MoreHorizontal size={20} strokeWidth={1.8} aria-hidden="true" />
            More
          </button>
        </div>
      </nav>

      <Drawer open={isMenuOpen} title="Account" onClose={() => setIsMenuOpen(false)}>
        {menuContent}
      </Drawer>

      <footer className="border-t border-line bg-white mt-auto">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-5 py-6 text-sm text-muted md:flex-row md:items-center md:justify-between md:px-9">
          <p className="max-w-xl leading-6">
            Tokologue connects customers directly with sellers. We do not process payments or arrange delivery.
          </p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-1">
            <Link to="/discover" className="font-semibold text-brand-dark hover:underline">
              Browse shops
            </Link>
            <Link to="/workspace/account" className="font-semibold text-brand-dark hover:underline">
              Account
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
