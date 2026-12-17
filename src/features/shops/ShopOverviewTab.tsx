import { Link, useParams } from 'react-router-dom'
import { ArrowRight, Check, Copy, Share2 } from 'lucide-react'
import { useToast } from '../../components/feedback/toast-context'
import { shopStatusDescriptions, shopStatusLabels } from '../../lib/copy'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useSellerCatalogue } from '../products/useProducts'
import { buildPublicShopUrl } from './publicShopUrl'
import { useShop } from './useShops'

export function ShopOverviewTab() {
  const { shopId = '' } = useParams()
  const shopQuery = useShop(shopId)
  const catalogueQuery = useSellerCatalogue(shopId, { page: 0, pageSize: 1 })
  const toast = useToast()
  const shop = shopQuery.data ?? null

  if (shopQuery.isLoading) {
    return <p role="status" className="text-sm text-muted">Loading shop…</p>
  }
  if (!shop) return null

  const publicUrl = buildPublicShopUrl(shop.slug)
  const productCount = catalogueQuery.data?.totalCount ?? 0
  const canShare = 'share' in navigator && typeof navigator.share === 'function'

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl)
      toast.success('Shop link copied.')
    } catch {
      toast.error('Could not copy link.')
    }
  }

  const shareLink = async () => {
    if (!navigator.share) {
      await copyLink()
      return
    }
    try {
      await navigator.share({ title: shop.name, url: publicUrl })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        await copyLink()
      }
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

        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-4">
          <div className="rounded-xl border border-line bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Products</p>
            <p className="mt-1 text-xl font-semibold text-ink">
              {productCount} {productCount === 1 ? 'product' : 'products'}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">First published</p>
            <p className="mt-1 text-sm text-muted">
              {shop.publishedAt
                ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(shop.publishedAt))
                : 'Not published'}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Visibility</p>
            <p className="mt-1 text-sm text-muted">{shopStatusLabels[shop.status]}</p>
          </div>
          <div className="rounded-xl border border-line bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Shop link</p>
            <p className="mt-1 truncate text-sm font-medium text-ink">{shop.slug}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void copyLink()}
            aria-label="Copy shop link"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
          >
            <Copy size={16} aria-hidden="true" /> Copy link
          </button>
          {canShare ? (
            <button
              type="button"
              onClick={() => void shareLink()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
            >
              <Share2 size={16} aria-hidden="true" /> Share
            </button>
          ) : null}
          <a
            href={publicUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
          >
            <Check size={16} aria-hidden="true" /> View shop page
          </a>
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
