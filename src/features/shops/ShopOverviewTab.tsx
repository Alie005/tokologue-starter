import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Check, Copy, Share2 } from 'lucide-react'
import { useToast } from '../../components/feedback/toast-context'
import { shopStatusDescriptions, shopStatusLabels } from '../../lib/copy'
import { useSellerCatalogue } from '../products/useProducts'
import { buildPublicShopUrl } from './publicShopUrl'
import { useShop } from './useShops'

export function ShopOverviewTab() {
  const { shopId = '' } = useParams()
  const shopQuery = useShop(shopId)
  const catalogueQuery = useSellerCatalogue(shopId, { page: 0, pageSize: 1 })
  const toast = useToast()
  const [copyFailed, setCopyFailed] = useState(false)
  const shop = shopQuery.data ?? null

  if (shopQuery.isLoading) {
    return <p role="status" className="text-sm text-muted">Loading shop…</p>
  }
  if (!shop) return null

  const isPublic = shop.status === 'published' || shop.status === 'unlisted'
  const publicUrl = buildPublicShopUrl(shop.slug)
  const productCount = catalogueQuery.data?.totalCount ?? 0
  const canShare = 'share' in navigator && typeof navigator.share === 'function'

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopyFailed(false)
      toast.success('Shop link copied.')
    } catch {
      setCopyFailed(true)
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
      <section className="rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="shop-overview-status-heading">
        <h2 id="shop-overview-status-heading" className="text-lg font-semibold text-ink">Status</h2>
        <p className="mt-2 text-sm text-muted">
          <span className="font-medium text-ink">{shopStatusLabels[shop.status]}</span> — {shopStatusDescriptions[shop.status]}
        </p>
        <p className="mt-2 text-sm text-muted">
          {productCount} {productCount === 1 ? 'product' : 'products'} in this shop.{' '}
          <Link to={`/workspace/shops/${shop.id}/products`} className="font-semibold text-brand-dark underline">Manage products</Link>
        </p>
        <p className="mt-2 text-xs text-muted">
          First published:{' '}
          {shop.publishedAt
            ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(shop.publishedAt))
            : 'Not published'}
        </p>
      </section>

      <section className="rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="shop-overview-link-heading">
        <h2 id="shop-overview-link-heading" className="text-lg font-semibold text-ink">Shop link</h2>
        {isPublic ? (
          <>
            <p className="mt-2 break-all text-sm text-muted">{publicUrl}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void copyLink()}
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
            {copyFailed ? (
              <p role="alert" className="mt-3 text-sm text-red-700">
                Could not copy automatically. Press and hold the link above to copy it.
              </p>
            ) : null}
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">
            Not public yet. Your shop link is <code className="font-medium text-ink">{shop.slug}</code> and will work once the shop is published.
          </p>
        )}
      </section>

      {shop.status === 'draft' ? (
        <section className="rounded-2xl border border-brand/25 bg-brand-soft p-5 md:p-6" aria-labelledby="shop-overview-next-heading">
          <h2 id="shop-overview-next-heading" className="font-semibold text-brand-dark">Next step: publish your shop</h2>
          <p className="mt-1 text-sm leading-6 text-brand-dark/80">
            Publishing makes this shop public. Head to the Visibility tab when you are ready — your 30-day free trial starts when your first shop is published.
          </p>
          <Link
            to={`/workspace/shops/${shop.id}/visibility`}
            className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Go to Visibility
          </Link>
        </section>
      ) : null}
    </div>
  )
}
