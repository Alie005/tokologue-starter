import { useState } from 'react'
import { Home, MoreHorizontal, Package, ShieldCheck, Store, UserRound } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { TokologueMark } from '../../components/brand/TokologueMark'
import { Drawer } from '../../components/ui/Drawer'
import { useAuth } from '../../features/auth/auth-context'
import { SignOutButton } from '../../features/auth/SignOutButton'
import { ShopSwitcher } from '../../features/shops/ShopSwitcher'
import { useSellerAccounts } from '../../features/shops/useSellerAccounts'

interface NavItem {
  label: string
  href: string
  icon: typeof Home
  end?: boolean
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Home', href: '/workspace', icon: Home, end: true },
  { label: 'Shops', href: '/workspace/shops', icon: Store },
  { label: 'Products', href: '/workspace/products', icon: Package },
]

function titleForRoute(pathname: string): string {
  if (pathname === '/workspace/shops') return 'Shops'
  if (pathname.startsWith('/workspace/shops/')) return 'Shop'
  if (pathname.startsWith('/workspace/products')) return 'Products'
  if (pathname === '/workspace/account') return 'Account'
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
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const isModerator = user?.app_metadata?.platform_role === 'platform_moderator'
  const primaryAccount = sellerAccounts[0] ?? null
  const avatarLabel = (user?.email ?? 'S').trim().charAt(0).toUpperCase() || 'S'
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
      <nav className="space-y-1" aria-label="Account menu">
        <NavLink to="/workspace/account" onClick={() => setIsMenuOpen(false)} className={navClassName}>
          <UserRound size={18} strokeWidth={1.8} aria-hidden="true" /> Account
        </NavLink>
        <NavLink to="/workspace/shops" onClick={() => setIsMenuOpen(false)} className={navClassName}>
          <Store size={18} strokeWidth={1.8} aria-hidden="true" /> Shops
        </NavLink>
        {isModerator ? (
          <NavLink to="/workspace/moderation" onClick={() => setIsMenuOpen(false)} className={navClassName}>
            <ShieldCheck size={18} strokeWidth={1.8} aria-hidden="true" /> Shop moderation
          </NavLink>
        ) : null}
      </nav>
      <SignOutButton />
    </div>
  )

  return (
    <div className="min-h-dvh bg-canvas text-ink">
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
            </NavLink>
          ))}
          <NavLink to="/workspace/account" className={navClassName}>
            <UserRound size={18} strokeWidth={1.8} aria-hidden="true" />
            Account
          </NavLink>
          {isModerator ? (
            <NavLink to="/workspace/moderation" className={navClassName}>
              <ShieldCheck size={18} strokeWidth={1.8} aria-hidden="true" />
              Shop moderation
            </NavLink>
          ) : null}
        </nav>

        <div className="mt-auto border-t border-line pt-4">
          <button
            type="button"
            onClick={() => setIsMenuOpen(true)}
            className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-muted transition hover:bg-canvas hover:text-ink"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#f2e8d9] text-xs font-semibold text-[#8a6234]" aria-hidden="true">
              {avatarLabel}
            </span>
            <span className="min-w-0 flex-1 truncate">{user?.email ?? 'Seller'}</span>
          </button>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-10 flex min-h-[72px] items-center justify-between gap-3 border-b border-line bg-white/90 px-5 py-3 backdrop-blur md:px-9">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/workspace" aria-label="Tokologue seller home" className="lg:hidden">
              <TokologueMark size="sm" />
            </Link>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{pageTitle}</p>
              <p className="hidden text-xs text-muted sm:block">Your business, organised.</p>
            </div>
            <ShopSwitcher />
          </div>
          <button
            type="button"
            onClick={() => setIsMenuOpen(true)}
            aria-label="Open account menu"
            className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-white p-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#f2e8d9] text-xs font-semibold text-[#8a6234]" aria-hidden="true">
              {avatarLabel}
            </span>
            <span className="hidden max-w-40 truncate font-medium sm:inline">{user?.email ?? 'Seller'}</span>
          </button>
        </header>

        <main tabIndex={-1} className="mx-auto w-full max-w-7xl px-5 py-8 pb-28 outline-none md:px-9 md:py-10 lg:pb-10">
          <Outlet />
        </main>
      </div>

      <nav aria-label="Seller" className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white/95 backdrop-blur lg:hidden">
        <div className="grid grid-cols-4 pb-[env(safe-area-inset-bottom)]">
          {NAV_ITEMS.map(({ label, href, icon: Icon, end }) => (
            <NavLink
              key={label}
              to={href}
              end={end}
              className={({ isActive }) =>
                `flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-medium ${
                  isActive ? 'text-brand-dark' : 'text-muted'
                }`
              }
            >
              <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setIsMenuOpen(true)}
            className="flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-medium text-muted"
          >
            <MoreHorizontal size={20} strokeWidth={1.8} aria-hidden="true" />
            More
          </button>
        </div>
      </nav>

      <Drawer open={isMenuOpen} title="Account" onClose={() => setIsMenuOpen(false)}>
        {menuContent}
      </Drawer>
    </div>
  )
}
