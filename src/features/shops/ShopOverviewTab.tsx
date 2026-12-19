import { Link, useParams } from 'react-router-dom'
import { ArrowRight, Copy } from 'lucide-react'
import { useToast } from '../../components/feedback/toast-context'
import { shopStatusDescriptions, shopStatusLabels } from '../../lib/copy'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useSellerCatalogue } from '../products/useProducts'
import { useSellerOrderCounts } from '../orders/useSellerOrders'
import { buildPublicShopUrl } from './publicShopUrl'
import { useShop } from './useShops'

export function ShopOverviewTab() {
  const { shopId = '' } = useParams()
  const shopQuery = useShop(shopId)
  const catalogueQuery = useSellerCatalogue(shopId, { page: 0, pageSize: 1 })
  const countsQuery = useSellerOrderCounts(shopId)
  const toast = useToast()
  const shop = shopQuery.data ?? null

  if (shopQuery.isLoading) {
    return <p role="status" className="text-sm text-muted">Loading shop…</p>
  }
  if (!shop) return null

  const publicUrl = buildPublicShopUrl(shop.slug)
  const productCount = catalogueQuery.data?.totalCount ?? 0
  const pendingOrdersCount = countsQuery.data?.pending ?? 0
  const isVisible = shop.status === 'published' || shop.status === 'unlisted'
  const publishedDate = shop.publishedAt
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(shop.publishedAt))
    : 'Not published'

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl)
      toast.success('Shop link copied.')
    } catch {
      toast.error('Could not copy link.')
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-line bg-white p-6 shadow-soft md:p-7" aria-labelledby="shop-overview-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 id="shop-overview-heading" className="text-lg font-semibold text-ink">Overview</h2>
            <p className="mt-1 text-sm text-muted">{shopStatusDescriptions[shop.status]}</p>
          </div>
          <StatusBadge kind="shop" status={shop.status} />
        </div>

        <div className="space-y-4 rounded-xl border border-line bg-canvas p-5 text-sm text-ink">
          <p className="font-semibold">
            Status: {shopStatusLabels[shop.status]} — {isVisible ? 'visible to buyers' : 'hidden from buyers'}
          </p>
          <p className="text-muted">
            {publishedDate} · {productCount} {productCount === 1 ? 'product live' : 'products live'} · {pendingOrdersCount} {pendingOrdersCount === 1 ? 'pending order' : 'pending orders'}
          </p>
          <div>
            <p className="font-medium text-ink">Drop this link on your socials and bring in the orders:</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="text"
                readOnly
                value={publicUrl}
                className="w-full min-w-0 flex-[1_1_16rem] rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink"
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                onClick={() => void copyLink()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
              >
                <Copy size={16} aria-hidden="true" /> Copy
              </button>
              <a
                href={publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
              >
                View
              </a>
            </div>
          </div>
        </div>

        {shop.status === 'draft' ? (
          <div className="mt-4 rounded-xl border border-brand/25 bg-brand-soft p-4 md:p-5" aria-labelledby="shop-overview-next-heading">
            <h3 id="shop-overview-next-heading" className="font-semibold text-brand-dark">Next step: publish your shop</h3>
            <p className="mt-1 text-sm leading-6 text-brand-dark/80">
              Publishing makes this shop public. Head to the Visibility tab when you are ready — your 28-day free trial starts when your first shop is published.
            </p>
            <Link
              to={`/workspace/shops/${shop.id}/visibility`}
              className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
            >
              Go to Visibility <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        ) : null}
      </section>
    </div>
  )
}
