import { useState } from 'react'
import { Plus, Store } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Drawer } from '../../components/ui/Drawer'
import { useAuth } from '../auth/auth-context'
import { useSellerCatalogue } from '../products/useProducts'
import { ShopCreationForm } from './ShopCreationForm'
import { TrialBanner } from './TrialBanner'
import { useCurrentShop } from './useCurrentShop'
import { useSellerAccounts } from './useSellerAccounts'

const GETTING_STARTED_STEPS = [
  {
    title: '1. Create your seller account',
    description: 'Register and access your seller workspace to manage shops, products, and customer orders.',
  },
  {
    title: '2. Set up your shop',
    description: 'Create your shop, choose its identity, and configure your contact details and fulfilment methods.',
  },
  {
    title: '3. Add your products',
    description: 'Add products with photos, prices, options or variants, and stock tracking where needed.',
  },
  {
    title: '4. Prepare your shop for customers',
    description: 'Make your shop available to buyers and obtain your public shop link.',
  },
  {
    title: '5. Share your shop or product links',
    description: 'Share your shop or product links on TikTok, WhatsApp, and other social platforms. Customers can browse your products and place orders directly through Tokologue instead of sending you order requests through DMs.',
  },
  {
    title: '6. Review and accept customer orders',
    description: 'Accept or reject each order. For products with stock tracking enabled, stock is deducted when you accept an order, helping you manage available quantities and avoid accepting more than you can fulfill.',
  },
  {
    title: '7. Fulfil your first order',
    description: 'Proceed with accepted orders and update their status as they move through your fulfilment workflow.',
  },
] as const

interface NodeLinkProps {
  index: number
  title: string
  state: 'current' | 'upcoming' | 'coming-soon'
  href?: string
}

function NodeLink({ index, title, state, href }: NodeLinkProps) {
  const isCurrent = state === 'current'
  const nodeClasses = `grid h-10 w-10 shrink-0 place-items-center rounded-full text-xs font-semibold transition ${
    isCurrent
      ? 'bg-brand-soft text-brand-dark'
      : 'bg-canvas text-muted'
  }`

  return (
    <div className="flex items-start gap-4">
      <div className="relative shrink-0">
        <div className={nodeClasses}>
          {String(index + 1)}
        </div>
        {index < GETTING_STARTED_STEPS.length - 1 && (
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
  currentShopId,
}: GettingStartedProgressionProps) {
  const currentIndex = 0
  const hrefFor = (index: number): string | undefined => {
    if (!currentShopId) return index === 0 ? '/workspace/shops' : undefined
    const shopPath = `/workspace/shops/${currentShopId}`
    if (index === 1) return `${shopPath}/details`
    if (index === 2 || index === 3) return `${shopPath}/products`
    if (index === 4) return `${shopPath}/visibility`
    if (index === 5 || index === 6) return `${shopPath}/orders`
    return undefined
  }

  return (
    <section id="getting-started" className="rounded-2xl border border-line bg-white p-6 shadow-soft md:p-7" aria-labelledby="getting-started-heading">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <h2 id="getting-started-heading" className="font-semibold">Getting started</h2>
          <p className="mt-1 text-sm text-muted">A guided path from setup to your first completed order.</p>
        </div>
      </div>

      <div className="space-y-6">
        {GETTING_STARTED_STEPS.map((step, index) => (
          <NodeLink
            key={step.title}
            index={index}
            title={step.title}
            state={index === currentIndex ? 'current' : 'upcoming'}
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
  const { shopId, shops } = useCurrentShop()
  const catalogueQuery = useSellerCatalogue(shopId, { page: 0, pageSize: 1 })
  const [isCreatingShop, setIsCreatingShop] = useState(false)

  const primaryAccount = sellerAccounts[0] ?? null
  const productCount = catalogueQuery.data?.totalCount ?? 0
  const hasPublishedShop = shops.some((shop) => shop.status === 'published')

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
