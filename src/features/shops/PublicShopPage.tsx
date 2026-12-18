import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Check, Copy } from 'lucide-react'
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
  const shop = shopQuery.data ?? null
  const isTemporarilyClosed = shop?.status === 'temporarily_closed'
  const isExpired = Boolean(shop?.isExpired)
  const cannotAcceptOrders = isTemporarilyClosed || isExpired
  const hasContactLinks = shop && !cannotAcceptOrders && shopContactLinks(shop).length > 0

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
  }, [])

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopyStatus('copied')
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopyStatus('idle'), 2200)
    } catch {
      setCopyStatus('error')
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
      <header className="overflow-hidden rounded-2xl border border-line bg-brand px-6 py-8 text-white shadow-soft md:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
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
          <div className="w-full sm:w-auto">
            <label className="sr-only" htmlFor="public-shop-url">Public shop URL</label>
            <div className="flex items-center gap-2">
              <input
                id="public-shop-url"
                aria-label="Public shop URL"
                readOnly
                value={publicUrl}
                onFocus={(event) => event.currentTarget.select()}
                className="w-full min-w-0 flex-[1_1_12rem] rounded-xl border border-white/30 bg-white/10 px-3 py-2 text-xs text-white placeholder-white/70 sm:w-56"
              />
              <button
                type="button"
                onClick={copyUrl}
                className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
              >
                {copyStatus === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                Copy URL
              </button>
            </div>
            {copyStatus === 'copied' ? (
              <p role="status" className="mt-1 text-[11px] font-medium text-white">Shop URL copied.</p>
            ) : null}
            {copyStatus === 'error' ? (
              <p role="alert" className="mt-1 text-[11px] text-amber-200">
                Select the URL above to copy it manually.
              </p>
            ) : null}
          </div>
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">{shop.name}</h1>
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
            : 'This shop is temporarily unavailable and cannot accept orders.'}
        </p>
      ) : null}

      {hasContactLinks ? (
        <div className="mt-6 flex flex-col items-center gap-4">
          <ShopContactLinks shop={shop} />
        </div>
      ) : null}

      <PublicShopProducts slug={slug} />
    </div>
  )
}
