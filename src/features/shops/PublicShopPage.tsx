import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Check, Copy, Share2 } from 'lucide-react'
import { buildPublicShopUrl } from './publicShopUrl'
import { PublicShopProducts } from '../products/PublicShopProducts'
import { ShopContactLinks } from './ShopContactLinks'
import { usePublicShop } from './useShops'

export function PublicShopPage() {
  const { slug = '' } = useParams()
  const shopQuery = usePublicShop(slug)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const publicUrl = slug ? buildPublicShopUrl(slug) : ''
  const canShare = 'share' in navigator && typeof navigator.share === 'function'
  const shop = shopQuery.data ?? null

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
      <header className="overflow-hidden rounded-2xl border border-line bg-brand px-6 py-8 text-white shadow-soft md:px-8">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">Tokologue shop</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">{shop.name}</h1>
        {shop.description ? (
          <p className="mt-3 max-w-2xl whitespace-pre-line text-sm leading-6 text-white/85">{shop.description}</p>
        ) : null}
      </header>

      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <ShopContactLinks shop={shop} />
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
