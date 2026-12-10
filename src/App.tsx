import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  Bell,
  Boxes,
  ChartNoAxesCombined,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  LayoutDashboard,
  Package,
  Plus,
  Search,
  Settings2,
  Store,
  Users,
} from 'lucide-react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './features/auth/auth-context'
import { AuthScreen } from './features/auth/AuthScreen'
import { AuthRoute } from './features/auth/AuthRoute'
import { ProtectedRoute } from './features/auth/ProtectedRoute'
import { ConfigurationNotice, LoadingScreen } from './features/auth/AuthStatus'
import { SignOutButton } from './features/auth/SignOutButton'
import { ShopCreationForm } from './features/shops/ShopCreationForm'
import { ShopLookupForm } from './features/shops/ShopLookupForm'
import { ShopList } from './features/shops/ShopList'
import { SellerIdCard } from './features/shops/SellerIdCard'
import { SellerAccountWorkspace } from './features/shops/SellerAccountWorkspace'
import { PublicShopPage } from './features/shops/PublicShopPage'
import { ProductCataloguePage } from './features/products/ProductCataloguePage'
import { ProductDetailPage } from './features/products/ProductDetailPage'
import { PublicProductPage } from './features/products/PublicProductPage'
import { TrialSummaryCard } from './features/shops/TrialSummaryCard'
import { ModerationPage } from './features/shops/ModerationPage'
import { useSellerAccounts } from './features/shops/useSellerAccounts'

const navigation = [
  { label: 'Overview', icon: LayoutDashboard, active: true, href: `${import.meta.env.BASE_URL}workspace` },
  { label: 'Shops', icon: Store },
  { label: 'Products', icon: Package, href: `${import.meta.env.BASE_URL}workspace/products` },
  { label: 'Orders', icon: ClipboardList },
  { label: 'Inventory', icon: Boxes },
  { label: 'Customers', icon: Users },
]

function SellerWorkspace() {
  const { user } = useAuth()
  const { data: sellerAccounts = [], isLoading: isSellerAccountsLoading } = useSellerAccounts()
  const [isCreatingShop, setIsCreatingShop] = useState(false)
  const [isFindingShop, setIsFindingShop] = useState(false)
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const activeAccountId = sellerAccounts.some((account) => account.id === selectedAccountId)
    ? selectedAccountId
    : sellerAccounts[0]?.id ?? ''

  useEffect(() => {
    if (activeAccountId !== selectedAccountId) setSelectedAccountId(activeAccountId)
  }, [activeAccountId, selectedAccountId])

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 border-r border-line bg-white px-5 py-6 lg:flex lg:flex-col">
        <a href={import.meta.env.BASE_URL} className="mb-10 flex items-center gap-3 px-2">
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-brand text-lg font-bold text-white">t</span>
          <span>
            <span className="block text-lg font-semibold tracking-tight">tokologue</span>
            <span className="block text-xs text-muted">Seller workspace</span>
          </span>
        </a>

        <p className="mb-3 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">Workspace</p>
        <nav className="space-y-1">
          {navigation.map(({ label, icon: Icon, active, href }) => (
            <a
              key={label}
              href={href ?? '#'}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                active ? 'bg-brand-soft text-brand-dark' : 'text-muted hover:bg-canvas hover:text-ink'
              }`}
            >
              <Icon size={18} strokeWidth={1.8} />
              {label}
            </a>
          ))}
        </nav>

        <div className="mt-auto rounded-2xl bg-[#f5f4ef] p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <CircleHelp size={16} /> Need a hand?
          </div>
          <p className="mb-3 text-xs leading-5 text-muted">Your seller tools and catalogue will live here.</p>
          <a href="#getting-started" className="text-xs font-semibold text-brand-dark hover:underline">Getting started <ArrowUpRight className="inline" size={13} /></a>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-10 flex h-[72px] items-center justify-between border-b border-line bg-white/90 px-5 backdrop-blur md:px-9">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-sm font-bold text-white lg:hidden">t</span>
            <div>
              <p className="text-sm font-semibold">Workspace overview</p>
              <p className="hidden text-xs text-muted sm:block">Your business, organised.</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button aria-label="Search (not yet active)" className="hidden rounded-xl border border-line p-2.5 text-muted sm:block"><Search size={17} /></button>
            <button aria-label="Notifications (not yet active)" className="rounded-xl border border-line p-2.5 text-muted"><Bell size={17} /></button>
            <button className="flex items-center gap-2 rounded-xl border border-line p-2 text-sm">
              <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#f2e8d9] text-xs font-semibold text-[#8a6234]">S</span>
              <span className="hidden font-medium sm:inline">Starter account</span>
              <ChevronDown size={15} className="text-muted" />
            </button>
            <SignOutButton />
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-5 py-8 md:px-9 md:py-10">
          <SellerIdCard sellerAccounts={sellerAccounts} isLoading={isSellerAccountsLoading} />
          {activeAccountId ? <TrialSummaryCard sellerAccountId={activeAccountId} /> : null}

          <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-brand">Your workspace</p>
              <h1 className="text-3xl font-semibold tracking-tight md:text-[2.15rem]">Good things start here.</h1>
              <p className="mt-2 max-w-xl text-sm leading-6 text-muted">Set up your first shop, add products and get ready to receive orders.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                aria-expanded={isCreatingShop}
                aria-controls="shop-creation-panel"
                onClick={() => {
                  setIsFindingShop(false)
                  setIsCreatingShop((open) => !open)
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-dark"
              >
                <Plus size={17} /> Create a shop
              </button>
              <button
                type="button"
                aria-expanded={isFindingShop}
                aria-controls="shop-lookup-panel"
                onClick={() => {
                  setIsCreatingShop(false)
                  setIsFindingShop((open) => !open)
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-3 text-sm font-semibold text-ink transition hover:bg-canvas"
              >
                <Store size={17} /> Find existing shop
              </button>
            </div>
          </div>

          {isCreatingShop ? (
            <div id="shop-creation-panel">
              <ShopCreationForm
                sellerAccounts={sellerAccounts}
                onClose={() => setIsCreatingShop(false)}
              />
            </div>
          ) : null}
          {isFindingShop ? (
            <div id="shop-lookup-panel">
              <ShopLookupForm sellerAccounts={sellerAccounts} />
            </div>
          ) : null}

          <ShopList
            sellerAccounts={sellerAccounts}
            selectedAccountId={activeAccountId}
            onSelectedAccountChange={setSelectedAccountId}
          />
          {user?.app_metadata?.platform_role === 'platform_moderator' ? (
            <a href={`${import.meta.env.BASE_URL}workspace/moderation`} className="mb-6 inline-block text-sm font-semibold text-brand-dark underline">
              Open platform moderation
            </a>
          ) : null}

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Workspace summary">
            {[
              { label: 'Shops', value: '—', note: 'Not set up yet', icon: Store },
              { label: 'Products', value: '—', note: 'Your catalogue starts here', icon: Package },
              { label: 'Orders', value: '—', note: 'No orders yet', icon: ClipboardList },
              { label: 'Inventory items', value: '—', note: 'Stock overview', icon: ChartNoAxesCombined },
            ].map(({ label, value, note, icon: Icon }) => (
              <div key={label} className="rounded-2xl border border-line bg-white p-5 shadow-soft">
                <div className="mb-5 flex items-center justify-between">
                  <span className="text-sm text-muted">{label}</span>
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand"><Icon size={17} /></span>
                </div>
                <p className="text-3xl font-semibold tracking-tight">{value}</p>
                <p className="mt-1 text-xs text-muted">{note}</p>
              </div>
            ))}
          </section>

          <section id="getting-started" className="mt-7 grid gap-5 xl:grid-cols-[1.5fr_1fr]">
            <div className="rounded-2xl border border-line bg-white p-6 shadow-soft md:p-7">
              <div className="mb-6 flex items-center justify-between">
                <div>
                  <h2 className="font-semibold">Getting started</h2>
                  <p className="mt-1 text-sm text-muted">A simple path from setup to your first order.</p>
                </div>
                <span className="rounded-full bg-[#f5f4ef] px-3 py-1 text-xs font-medium text-muted">0 of 4 complete</span>
              </div>
              <div className="space-y-5">
                {[
                  ['01', 'Create your shop', 'Give your shop a name and introduce what you sell.'],
                  ['02', 'Add your products', 'Build your catalogue with photos, prices and descriptions.'],
                  ['03', 'Set up inventory', 'Choose whether to track stock for each product.'],
                  ['04', 'Share your catalogue', 'Let customers browse and place structured orders.'],
                ].map(([number, title, description], index) => (
                  <div key={number} className="flex gap-4">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-xs font-semibold ${index === 0 ? 'bg-brand text-white' : 'bg-canvas text-muted'}`}>{number}</span>
                    <div className="pt-0.5">
                      <p className="text-sm font-semibold">{title}</p>
                      <p className="mt-1 text-xs leading-5 text-muted">{description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-brand p-6 text-white shadow-soft md:p-7">
              <div className="mb-8 flex items-center justify-between">
                <span className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-medium tracking-wide text-white/90">TOKOLOGUE BASICS</span>
                <Settings2 size={18} className="text-white/70" />
              </div>
              <h2 className="max-w-xs text-2xl font-semibold leading-tight tracking-tight">Your catalogue. Your customers. Your way.</h2>
              <p className="mt-3 text-sm leading-6 text-white/75">Tokologue gives your business a clear place to show products and manage incoming orders — while you stay in control of payment and delivery.</p>
              <div className="mt-8 border-t border-white/20 pt-5">
                <p className="text-xs leading-5 text-white/70">Create shops, find them by public URL slug, and edit shop names and descriptions.</p>
              </div>
            </div>
          </section>

          <footer className="mt-10 flex flex-col gap-2 border-t border-line py-5 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
            <span>Tokologue · Initial development workspace</span>
            <span>Starter UI — no live business data connected</span>
          </footer>
        </main>
      </div>
    </div>
  )
}

export default function App() {
  const { status } = useAuth()

  if (status === 'loading') {
    return <LoadingScreen />
  }

  if (status === 'unconfigured') {
    return <ConfigurationNotice />
  }

  return (
    <Routes>
      <Route path="/shop/:slug/products/:productId" element={<PublicProductPage />} />
      <Route path="/shop/:slug" element={<PublicShopPage />} />
      <Route element={<AuthRoute />}>
        <Route path="/auth" element={<AuthScreen />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route
          path="/workspace"
          element={
            <SellerAccountWorkspace>
              <SellerWorkspace />
            </SellerAccountWorkspace>
          }
        />
        <Route path="/workspace/products" element={<ProductCataloguePage />} />
        <Route path="/workspace/products/:productId" element={<ProductDetailPage />} />
        <Route path="/workspace/moderation" element={<ModerationPage />} />
      </Route>
      <Route path="/" element={<IndexRedirect />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function IndexRedirect() {
  const { status } = useAuth()
  return <Navigate to={status === 'signed-in' ? '/workspace' : '/auth'} replace />
}
