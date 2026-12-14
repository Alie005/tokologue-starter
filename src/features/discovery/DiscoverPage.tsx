import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Search, Store } from 'lucide-react'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import { getProductErrorMessage } from '../products/productErrors'
import { CataloguePagination } from '../products/CataloguePagination'
import { publicShopPath } from '../shops/publicShopUrl'
import { useDiscoveryShops } from './useDiscovery'

const PAGE_SIZE = 24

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

  const [browseToolsOpen, setBrowseToolsOpen] = useState(() => Boolean(query.trim()))
  useEffect(() => {
    if (query.trim()) {
      setBrowseToolsOpen(true)
    }
  }, [query])

  const shopsQuery = useDiscoveryShops({
    search: query,
    page,
    pageSize: PAGE_SIZE,
  })

  const shops = shopsQuery.data?.shops ?? []
  const totalCount = shopsQuery.data?.totalCount ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))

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
          Choose a published shop, then browse and order its products.
        </p>
      </header>

      <details
        open={browseToolsOpen}
        onToggle={(event) => setBrowseToolsOpen(event.currentTarget.open)}
        className="mt-7 rounded-2xl border border-line bg-white shadow-soft"
      >
        <summary className="flex min-h-11 cursor-pointer items-center px-4 py-1 text-sm font-semibold text-ink">
          Browse tools
        </summary>
        <div className="space-y-3 px-4 pb-4">
          <form onSubmit={handleSearch} role="search" className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <div>
              <label className={labelClasses} htmlFor="discovery-search">
                Search shops
              </label>
              <div className="relative">
                <Search
                  size={16}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                />
                <input
                  id="discovery-search"
                  type="search"
                  className={`${inputClasses} pl-9`}
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search shop names or descriptions"
                />
              </div>
            </div>
            <button
              type="submit"
              className="inline-flex min-h-11 items-end justify-center rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-soft transition hover:bg-brand-dark sm:self-end"
            >
              Search
            </button>
          </form>
        </div>
      </details>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted" role="status">
          {shopsQuery.isLoading
            ? 'Loading shops…'
            : totalCount === 1
              ? '1 shop'
              : `${totalCount} shops`}
        </p>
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

      {shopsQuery.isError ? (
        <section className="mt-4 rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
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
        </section>
      ) : shopsQuery.isLoading ? (
        <div
          role="status"
          aria-label="Loading shops"
          className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4"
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
        <p className="mt-4 rounded-xl bg-white px-4 py-8 text-center text-sm text-muted shadow-soft">
          {query.trim() ? 'No published shops match your search.' : 'No published shops are available yet.'}
        </p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shops.map((shop) => (
            <li key={shop.slug}>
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
                  <p className="mt-3 line-clamp-3 text-sm leading-6 text-muted">{shop.description}</p>
                ) : null}
                <p className="mt-3 text-xs font-medium text-muted">
                  {shop.productCount === 1 ? '1 product' : `${shop.productCount} products`}
                </p>
                <Link
                  to={publicShopPath(shop.slug)}
                  className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-canvas"
                >
                  Visit shop
                </Link>
              </article>
            </li>
          ))}
        </ul>
      )}

      {totalPages > 1 ? (
        <CataloguePagination
          page={page}
          totalPages={totalPages}
          isFetching={shopsQuery.isFetching}
          onPrevious={() => updateParams({ page: page === 1 ? null : String(page - 1) })}
          onNext={() => updateParams({ page: String(page + 1) })}
        />
      ) : null}
    </div>
  )
}
