import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Check, Copy, MessageCircle, Share2 } from 'lucide-react'
import { buildPublicShopUrl } from './publicShopUrl'
import { PublicShopProducts } from '../products/PublicShopProducts'
import { shopContactLinks, ShopContactLinks } from './ShopContactLinks'
import { PublicFulfillmentInfo } from './PublicFulfillmentInfo'
import { usePublicShop } from './useShops'

export function PublicShopPage() {
  const { slug = '' } = useParams()
  const shopQuery = usePublicShop(slug)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const publicUrl = slug ? buildPublicShopUrl(slug) : ''
  const canShare = 'share' in navigator && typeof navigator.share === 'function'
  const shop = shopQuery.data ?? null
  const isTemporarilyClosed = shop?.status === 'temporarily_closed'
  const isExpired = Boolean(shop?.isExpired)
  const cannotAcceptOrders = isTemporarilyClosed || isExpired
  const whatsappLink = shop && !cannotAcceptOrders ? shopContactLinks(shop).find((link) => link.key === 'whatsapp') ?? null : null
  const shopInitial = (shop?.name ?? 'S').trim().charAt(0).toUpperCase() || 'S'
  const iconButtonClasses =
    'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-ink transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand'

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('error')
    }
  }

  async function shareUrl() {
    if (!navigator.share) {
      setCopyStatus('error')
      return
    }
    try {
      await navigator.share({
        title: shopQuery.data?.name ?? 'Tokologue shop',
        url: publicUrl,
      })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setCopyStatus('error')
      }
    }
  }

  if (shopQuery.isLoading) {
    return (
      <div role="status" aria-label="Loading shop">
        <div className="h-28 animate-tk-pulse rounded-2xl bg-line" aria-hidden="true" />
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="aspect-[4/3] animate-tk-pulse rounded-2xl bg-line" />
          ))}
        </div>
        <span className="sr-only">Loading shop…</span>
      </div>
    )
  }

  if (shopQuery.isError) {
    return (
      <section className="rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
        <h1 className="text-xl font-semibold">Shop unavailable</h1>
        <p className="mt-2 text-sm text-muted">This shop could not be loaded right now.</p>
        <button
          type="button"
          onClick={() => void shopQuery.refetch()}
          className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
        >
          Try again
        </button>
      </section>
    )
  }

  if (!shop) {
    return (
      <section className="rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
        <h1 className="text-xl font-semibold">Shop not found</h1>
        <p className="mt-2 text-sm text-muted">This shop isn’t available right now.</p>
      </section>
    )
  }

  return (
    <div>
      <div className="sticky top-0 z-30 -mx-5 mb-5 border-b border-line bg-white/95 px-5 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] backdrop-blur md:-mx-9 md:px-9">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-semibold text-brand-dark" aria-hidden="true">
            {shopInitial}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">{shop.name}</p>
            {shop.description ? (
              <p className="hidden truncate text-xs text-muted md:block">{shop.description.split('\n')[0]}</p>
            ) : null}
          </div>
          {whatsappLink ? (
            <a
              href={whatsappLink.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Chat with ${shop.name} on WhatsApp`}
              className={iconButtonClasses}
            >
              <MessageCircle size={18} aria-hidden="true" />
            </a>
          ) : null}
          <button type="button" onClick={copyUrl} aria-label="Copy shop URL" className={iconButtonClasses}>
            {copyStatus === 'copied' ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
          </button>
          {canShare ? (
            <button type="button" onClick={shareUrl} aria-label="Share shop" className={iconButtonClasses}>
              <Share2 size={18} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <header className="overflow-hidden rounded-2xl border border-line bg-brand px-6 py-8 text-white shadow-soft md:px-8">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">Tokologue shop</p>
          {isTemporarilyClosed ? (
            <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-brand-dark">
              Temporarily closed
            </span>
          ) : null}
          {isExpired ? (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-amber-900">
              Not accepting orders
            </span>
          ) : null}
        </div>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{shop.name}</h1>
        {shop.description ? (
          <p className="mt-3 max-w-2xl whitespace-pre-line text-sm leading-6 text-white/85">{shop.description}</p>
        ) : null}
        <div className="mt-4">
          <PublicFulfillmentInfo slug={slug} tone="dark" />
        </div>
      </header>

      {cannotAcceptOrders ? (
        <p role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
          {isTemporarilyClosed
            ? 'This shop is temporarily closed and is not accepting orders right now. You can still browse its products.'
            : "This shop's selling plan has expired, so it is not accepting orders right now. You can still browse its products."}
        </p>
      ) : null}

      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        {cannotAcceptOrders ? <span /> : <ShopContactLinks shop={shop} />}
        <div className="shrink-0">
          <label className="sr-only" htmlFor="public-shop-url">Public shop URL</label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="public-shop-url"
              aria-label="Public shop URL"
              readOnly
              value={publicUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="w-full min-w-0 flex-[1_1_13rem] rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink sm:w-64 sm:flex-none sm:text-xs"
            />
            <button
              type="button"
              onClick={copyUrl}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-white px-3 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
            >
              {copyStatus === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              Copy URL
            </button>
            {canShare ? (
              <button
                type="button"
                onClick={shareUrl}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-white px-3 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
              >
                <Share2 size={16} aria-hidden="true" /> Share
              </button>
            ) : null}
          </div>
          {copyStatus === 'copied' ? (
            <p role="status" className="mt-2 text-xs font-medium text-green-700">Shop URL copied.</p>
          ) : null}
          {copyStatus === 'error' ? (
            <p role="alert" className="mt-2 text-xs text-red-700">
              Copy or share is unavailable. Select the URL above to copy it manually.
            </p>
          ) : null}
        </div>
      </div>

      <PublicShopProducts slug={slug} />
    </div>
  )
}
