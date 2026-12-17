import { useState } from 'react'
import { ArrowRight, Check, Plus, Settings2, Store, UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Drawer } from '../../components/ui/Drawer'
import { useAuth } from '../auth/auth-context'
import { useSellerCatalogue } from '../products/useProducts'
import { ShopCreationForm } from './ShopCreationForm'
import { TrialBanner } from './TrialBanner'
import { useCurrentShop } from './useCurrentShop'
import { useSellerAccounts } from './useSellerAccounts'
import { useSellerOrderCountsAll } from '../orders/useSellerOrders'
import { useSellerTrialStatus } from './useSellerAccounts'
import { ShopSwitcher } from './ShopSwitcher'

function shopVisibilityLabel(status: string): string {
  const labels: Record<string, string> = {
    draft: 'Draft',
    published: 'Published',
    unlisted: 'Unlisted',
    temporarily_closed: 'Temporarily closed',
    suspended: 'Suspended',
    deleted: 'Deleted',
  }
  return labels[status] ?? status
}

function shopVisibilityDescription(status: string): string {
  const descriptions: Record<string, string> = {
    draft: 'Not public yet — only you can see this shop.',
    published: 'Visible to customers in discovery and by link.',
    unlisted: 'Hidden from search; the shop link still works.',
    temporarily_closed: 'Customers can browse but cannot order.',
    suspended: 'Suspended by Tokologue. Contact support if you think this is a mistake.',
    deleted: 'Removed from your shops and from customers’ view.',
  }
  return descriptions[status] ?? ''
}

function subscriptionStatusLabel(trialStatus: string | null): string {
  switch (trialStatus) {
    case 'not_started':
      return 'No plan active'
    case 'active':
      return 'Trial active'
    case 'expired':
      return 'Trial expired'
    default:
      return 'No plan active'
  }
}

function subscriptionStatusDescription(trialStatus: string | null): string {
  switch (trialStatus) {
    case 'not_started':
      return 'Subscribe to a plan to publish and accept orders.'
    case 'active':
      return 'Your shop is covered by an active trial or subscription.'
    case 'expired':
      return 'Your trial or subscription has expired. Renew to keep accepting orders.'
    default:
      return 'Subscribe to a plan to publish and accept orders.'
  }
}

const GETTING_STARTED_STEPS = [
  {
    title: 'Create your first shop',
    description: 'Give your shop a name and introduce what you sell. It starts as a draft.',
  },
  {
    title: 'Complete shop identity',
    description: 'Add your description, contact links and fulfilment preferences.',
  },
  {
    title: 'Add your products',
    description: 'Build your catalogue with photos, prices and descriptions.',
  },
  {
    title: 'Configure availability and inventory',
    description: 'Set when you are open and track product stock levels.',
  },
  {
    title: 'Publish your shop',
    description: 'Make your shop public so customers can discover it.',
  },
  {
    title: 'Receive orders',
    description: 'Orders arrive in your workspace for review.',
  },
  {
    title: 'Review and accept orders',
    description: 'Accept or reject each order. Stock is deducted when you accept.',
  },
  {
    title: 'Complete collection or delivery',
    description: 'Prepare orders for customer collection or arrange delivery yourself.',
  },
] as const

interface SelectedShopCardProps {
  shop: { id: string; name: string; description: string | null; status: string } | null
  pendingOrderCount: number
  trialStatus: string | null
  shops: Array<{ id: string; name: string }>
  onCreateShop: () => void
}

export function SelectedShopCard({
  shop,
  pendingOrderCount,
  trialStatus,
  shops,
  onCreateShop,
}: SelectedShopCardProps) {
  if (!shop) {
    return (
      <section className="rounded-2xl border border-line bg-white p-6 shadow-soft md:p-7 flex flex-col items-center justify-center text-center">
        <div className="mb-4 grid h-16 w-16 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-dark">
          <UserRound size={20} strokeWidth={2} aria-hidden="true" />
        </div>
        <h2 className="text-lg font-semibold text-ink">No shop yet</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          Create your first shop to start selling on Tokologue.
        </p>
        <button
          type="button"
          onClick={onCreateShop}
          className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-6 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark sm:text-sm"
        >
          <Plus size={17} aria-hidden="true" /> Create your shop
        </button>
      </section>
    )
  }

  const visibilityLabel = shopVisibilityLabel(shop.status)
  const visibilityDescription = shopVisibilityDescription(shop.status)
  const subscriptionLabel = subscriptionStatusLabel(trialStatus)
  const subscriptionDescription = subscriptionStatusDescription(trialStatus)
  const canOpen = shop.status !== 'deleted' && shop.status !== 'suspended'

  return (
    <section className="rounded-2xl border border-line bg-white p-6 shadow-soft md:p-7" aria-labelledby="selected-shop-heading">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-dark font-semibold">
<UserRound size={20} strokeWidth={2} aria-hidden="true" />
          </div>
          <div>
            <h2 id="selected-shop-heading" className="text-lg font-semibold tracking-tight text-ink">
              {shop.name}
            </h2>
            <p className="mt-0.5 text-sm text-muted">{shop.description ?? 'No description yet.'}</p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row items-end gap-3 sm:items-center">
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Visibility</p>
            <span className="inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold">
              {visibilityLabel}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Subscription</p>
            <span className="inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold">
              {subscriptionLabel}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Pending orders</p>
            <span className="text-sm font-semibold text-ink">{pendingOrderCount}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <dl>
          <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Status</dt>
          <dd className="mt-1 text-sm text-muted">{visibilityDescription}</dd>
        </dl>
        <dl>
          <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Plan</dt>
          <dd className="mt-1 text-sm text-muted">{subscriptionDescription}</dd>
        </dl>
        <dl>
          <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Shop URL</dt>
          <dd className="mt-1 text-sm text-muted break-all">{`/shop/${shop.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}</dd>
        </dl>
        <dl>
          <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Orders awaiting review</dt>
          <dd className="mt-1 text-sm text-muted">
            {pendingOrderCount > 0 ? `${pendingOrderCount} order${pendingOrderCount !== 1 ? 's' : ''}` : 'None'}
          </dd>
        </dl>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {canOpen ? (
          <Link
            to={`/workspace/shops/${shop.id}`}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark sm:text-sm"
          >
            Open Your Shop <ArrowRight size={16} aria-hidden="true" />
          </Link>
        ) : (
          <button
            type="button"
            disabled
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-canvas px-4 py-3 text-base font-semibold text-muted disabled:opacity-60 sm:text-sm"
          >
            Open Your Shop <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
        <Link
          to={`/workspace/shops/${shop.id}/details`}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-3 text-base font-semibold text-ink transition hover:bg-canvas sm:text-sm"
        >
          <Settings2 size={17} aria-hidden="true" /> Manage Shop
        </Link>
        {shops.length > 1 ? (
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Switch shop</span>
            <ShopSwitcher />
          </div>
        ) : null}
        <button
          type="button"
          onClick={onCreateShop}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-3 text-base font-semibold text-ink transition hover:bg-canvas sm:text-sm"
        >
          <Plus size={17} aria-hidden="true" /> Add Another Shop
        </button>
      </div>
    </section>
  )
}

interface NodeLinkProps {
  index: number
  title: string
  state: 'done' | 'current' | 'upcoming' | 'coming-soon'
  href?: string
}

function NodeLink({ index, title, state, href }: NodeLinkProps) {
  const isDone = state === 'done'
  const isCurrent = state === 'current'
  const nodeClasses = `grid h-10 w-10 shrink-0 place-items-center rounded-full text-xs font-semibold transition ${
    isDone
      ? 'bg-brand text-white'
      : isCurrent
        ? 'bg-brand-soft text-brand-dark'
        : 'bg-canvas text-muted'
  }`

  return (
    <div className="flex items-start gap-4">
      <div className="relative shrink-0">
        <div className={nodeClasses}>
          {isDone ? <Check size={14} /> : String(index + 1)}
        </div>
        {!isDone && index < GETTING_STARTED_STEPS.length - 1 && (
          <div className="absolute -top-3 left-1/2 -translate-x-1/2 h-px w-4 bg-line" aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0 pt-0.5">
        {href ? (
          <Link
            to={href}
            className={`block text-sm font-semibold transition ${isCurrent ? 'text-brand-dark' : 'text-ink'}`}
          >
            {title}
          </Link>
        ) : (
          <p className={`block text-sm font-semibold ${isCurrent ? 'text-brand-dark' : 'text-ink'}`}>{title}</p>
        )}
        <p className="mt-1 text-xs leading-5 text-muted">{GETTING_STARTED_STEPS[index].description}</p>
      </div>
    </div>
  )
}

interface GettingStartedProgressionProps {
  shopCount: number
  hasPublishedShop: boolean
  productCount: number
  currentShopId: string | null
}

export function GettingStartedProgression({
  shopCount,
  hasPublishedShop,
  productCount,
  currentShopId,
}: GettingStartedProgressionProps) {
  // Only mark milestones complete when the available data proves them. In
  // particular, shop identity, availability, orders, and fulfilment are not
  // inferred from merely having a shop or a product.
  const completed = [shopCount > 0, false, productCount > 0, false, hasPublishedShop, false, false, false]
  const currentIndex = completed.findIndex((done) => !done)
  const firstIncompleteIndex = currentIndex === -1 ? GETTING_STARTED_STEPS.length - 1 : currentIndex
  const hrefFor = (index: number): string | undefined => {
    if (!currentShopId) return index === 0 ? '/workspace/shops' : undefined
    const shopPath = `/workspace/shops/${currentShopId}`
    if (index === 1) return `${shopPath}/details`
    if (index === 2 || index === 3) return `${shopPath}/products`
    if (index === 4) return `${shopPath}/visibility`
    if (index === 5 || index === 6 || index === 7) return `${shopPath}/orders`
    return undefined
  }

  return (
    <section id="getting-started" className="rounded-2xl border border-line bg-white p-6 shadow-soft md:p-7" aria-labelledby="getting-started-heading">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <h2 id="getting-started-heading" className="font-semibold">Getting started</h2>
          <p className="mt-1 text-sm text-muted">A guided path from setup to your first completed order.</p>
        </div>
        <span className="shrink-0 rounded-full bg-[#f5f4ef] px-3 py-1 text-xs font-medium text-muted">
          {completed.filter(Boolean).length} of {GETTING_STARTED_STEPS.length} complete
        </span>
      </div>

      <div className="space-y-6">
        {GETTING_STARTED_STEPS.map((step, index) => (
          <NodeLink
            key={step.title}
            index={index}
            title={step.title}
            state={completed[index] ? 'done' : index === firstIncompleteIndex ? 'current' : 'upcoming'}
            href={hrefFor(index)}
          />
        ))}
      </div>
    </section>
  )
}

export function HomePage() {
  const { user } = useAuth()
  const { data: sellerAccounts = [] } = useSellerAccounts()
  const { shopId, shop: currentShop, shops } = useCurrentShop()
  const catalogueQuery = useSellerCatalogue(shopId, { page: 0, pageSize: 1 })
  const [isCreatingShop, setIsCreatingShop] = useState(false)

  const primaryAccount = sellerAccounts[0] ?? null
  const productCount = catalogueQuery.data?.totalCount ?? 0
  const hasPublishedShop = shops.some((shop) => shop.status === 'published')
  const accountId = primaryAccount?.id ?? ''
  const { data: trialStatus } = useSellerTrialStatus(accountId)
  const { data: orderCounts } = useSellerOrderCountsAll(null, Boolean(accountId))
  const realPendingCount = orderCounts?.pending ?? 0

  const shopsList = shops.map((s) => ({ id: s.id, name: s.name }))

  return (
    <div>
      {primaryAccount ? <TrialBanner sellerAccountId={primaryAccount.id} /> : null}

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
            onClick={() => setIsCreatingShop((open) => !open)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark sm:text-sm"
          >
            <Plus size={17} aria-hidden="true" /> Create a shop
          </button>
          <Link
            to="/workspace/shops"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-3 text-base font-semibold text-ink transition hover:bg-canvas sm:text-sm"
          >
            <Store size={17} aria-hidden="true" /> View your shops
          </Link>
        </div>
      </div>

      <Drawer open={isCreatingShop} title="Create a shop" onClose={() => setIsCreatingShop(false)}>
        <ShopCreationForm sellerAccounts={sellerAccounts} onClose={() => setIsCreatingShop(false)} />
      </Drawer>

      <SelectedShopCard
        shop={currentShop ? { id: currentShop.id, name: currentShop.name, description: currentShop.description, status: currentShop.status } : null}
        pendingOrderCount={realPendingCount}
        trialStatus={trialStatus?.status ?? null}
        shops={shopsList}
        onCreateShop={() => setIsCreatingShop(true)}
      />

      {user?.app_metadata?.platform_role === 'platform_moderator' ? (
        <Link to="/workspace/moderation" className="mb-6 inline-block text-sm font-semibold text-brand-dark underline">
          Open platform moderation
        </Link>
      ) : null}

      <GettingStartedProgression
        shopCount={shops.length}
        hasPublishedShop={hasPublishedShop}
        productCount={productCount}
        currentShopId={shopId}
      />
    </div>
  )
}
