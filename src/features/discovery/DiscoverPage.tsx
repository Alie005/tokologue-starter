import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Search, Store } from 'lucide-react'
import { errorClasses, inputClasses } from '../auth/styles'
import { usePublicShopCheckoutInfo } from '../checkout/useCheckout'
import { getProductErrorMessage } from '../products/productErrors'
import { CataloguePagination } from '../products/CataloguePagination'
import { publicShopPath } from '../shops/publicShopUrl'
import { useDiscoveryShops, type DiscoveryShop } from './useDiscovery'

const PAGE_SIZE = 20

function parsePage(value: string | null): number {
  const parsed = Number.parseInt(value ?? '0', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

/**
 * Shop-first discovery: customers browse published shops here and then
 * browse products inside each shop. There is deliberately no global
 * cross-shop product feed (legacy `?tab=products` links land here too).
 * Direct product URLs and in-shop browsing are unaffected.
 */
export function DiscoverPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get('q') ?? ''
  const page = parsePage(searchParams.get('page'))
  const [searchInput, setSearchInput] = useState(query)

  useEffect(() => {
    setSearchInput(query)
  }, [query])

  const shopsQuery = useDiscoveryShops({
    search: query,
    pageSize: PAGE_SIZE,
  })

  const shops = shopsQuery.data?.shops ?? []
  const totalCount = shopsQuery.data?.totalCount ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const pageShops = shops.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  function paramsWith(updates: Record<string, string | null>): URLSearchParams {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === '' || value === '0') {
        next.delete(key)
      } else {
        next.set(key, value)
      }
    }
    return next
  }

  function updateParams(updates: Record<string, string | null>) {
    setSearchParams(paramsWith(updates), { replace: true })
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    updateParams({ q: searchInput.trim() ? searchInput.trim() : null, page: null })
  }

  function clearFilters() {
    setSearchInput('')
    updateParams({ q: null, page: null })
  }

  const hasActiveFilters = Boolean(query.trim())

  return (
    <div>
      <header className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-dark">Tokologue discovery</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink md:text-4xl">Browse shops</h1>
        <p className="mt-3 text-sm leading-6 text-muted md:text-base">
          Pick a shop, see what's in stock, and send your order.
        </p>
      </header>

      <form onSubmit={handleSearch} role="search" className="mt-7 grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="relative min-w-0">
          <Search
            size={16}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            id="discovery-search"
            aria-label="Search shops"
            type="search"
            className={`${inputClasses} pl-9`}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search shop names or descriptions"
          />
        </div>
        <button
          type="submit"
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-soft transition hover:bg-brand-dark"
        >
          Search
        </button>
      </form>

      <section aria-label="Shop results and pagination" className="mt-5 rounded-2xl border border-line p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted" role="status">
            {shopsQuery.isLoading
              ? 'Loading shops…'
              : totalCount === 1
                ? '1 shop'
                : `${totalCount} shops`}
          </p>
          <div className="flex items-center gap-3">
            {!shopsQuery.isLoading && !shopsQuery.isError && totalPages > 1 ? (
              <p className="text-sm text-muted" role="status">
                Page {page + 1} of {totalPages}
              </p>
            ) : null}
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark hover:underline"
              >
                Clear search and filters
              </button>
            ) : null}
          </div>
        </div>

        {shopsQuery.isError ? (
          <div className="rounded-xl p-2" role="alert">
            <h2 className="text-lg font-semibold text-ink">Shops could not be loaded</h2>
            <p className="mt-2 text-sm text-muted">Please try again.</p>
            <p className={`${errorClasses} mt-4`}>
              {getProductErrorMessage(shopsQuery.error, 'Discovery could not be loaded.')}
            </p>
            <button
              type="button"
              onClick={() => void shopsQuery.refetch()}
              className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
            >
              Try again
            </button>
          </div>
        ) : shopsQuery.isLoading ? (
          <div
            role="status"
            aria-label="Loading shops"
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                aria-hidden="true"
                className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft"
              >
                <div className="aspect-[4/3] animate-tk-pulse bg-line" />
                <div className="space-y-2 p-4">
                  <div className="h-4 w-2/3 animate-tk-pulse rounded bg-line" />
                  <div className="h-3 w-1/3 animate-tk-pulse rounded bg-line" />
                </div>
              </div>
            ))}
          </div>
        ) : shops.length === 0 ? (
          <p className="px-2 py-8 text-center text-sm text-muted">
            {query.trim() ? 'No published shops match your search.' : 'No published shops are available yet.'}
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {pageShops.map((shop) => <DiscoveryShopCard key={shop.slug} shop={shop} />)}
          </ul>
        )}

        {!shopsQuery.isLoading && !shopsQuery.isError && totalPages > 1 ? (
          <CataloguePagination
            page={page}
            totalPages={totalPages}
            isFetching={shopsQuery.isFetching}
            onPrevious={() => updateParams({ page: page === 1 ? null : String(page - 1) })}
            onNext={() => updateParams({ page: String(page + 1) })}
          />
        ) : null}
      </section>

      <p className="mt-8 border-t border-line pt-5 text-sm leading-6 text-muted">
        <strong className="font-semibold text-ink">Collection:</strong> Pick up in person and pay at the shop. ·{' '}
        <strong className="font-semibold text-ink">Delivery:</strong> Seller ships via parcel; reach out to them to sort out payment and dispatch.
      </p>
    </div>
  )
}

function DiscoveryShopCard({ shop }: { shop: DiscoveryShop }) {
  const checkoutInfoQuery = usePublicShopCheckoutInfo(shop.slug)
  const fulfillmentMethods = checkoutInfoQuery.data?.fulfillmentMethods

  return (
    <li>
      <article className="flex h-full flex-col rounded-2xl border border-line bg-white p-5 shadow-soft">
        <div className="flex items-center gap-3">
          <span
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-semibold text-brand-dark"
            aria-hidden="true"
          >
            {shop.name.trim().charAt(0).toUpperCase() || <Store size={18} />}
          </span>
          <h2 className="min-w-0">
            <Link to={publicShopPath(shop.slug)} className="line-clamp-2 font-semibold text-ink hover:text-brand-dark">
              {shop.name}
            </Link>
          </h2>
        </div>
        {shop.description ? (
          <p className="mt-3 line-clamp-2 text-sm leading-6 text-muted">{shop.description}</p>
        ) : null}
        {fulfillmentMethods && (fulfillmentMethods.collection || fulfillmentMethods.delivery) ? (
          <ul aria-label="Fulfillment methods" className="mt-3 flex flex-wrap gap-2">
            {fulfillmentMethods.collection ? (
              <li className="rounded-full border border-line bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand-dark">
                Collection
              </li>
            ) : null}
            {fulfillmentMethods.delivery ? (
              <li className="rounded-full border border-line bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand-dark">
                Delivery
              </li>
            ) : null}
          </ul>
        ) : null}
        <Link
          to={publicShopPath(shop.slug)}
          className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-canvas"
        >
          Visit shop
        </Link>
      </article>
    </li>
  )
}
