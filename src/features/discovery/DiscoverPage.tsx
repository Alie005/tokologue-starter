import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ImageOff, Search, Store } from 'lucide-react'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import { formatKes } from '../products/money'
import { getProductErrorMessage } from '../products/productErrors'
import { usePlatformCategories } from '../products/useCategories'
import { CataloguePagination } from '../products/CataloguePagination'
import { useSignedImageUrls } from '../products/useProducts'
import { publicProductPath, publicShopPath } from '../shops/publicShopUrl'
import {
  useDiscoveryProducts,
  useDiscoveryShops,
  type DiscoveryProduct,
  type DiscoverySort,
  type DiscoveryTab,
} from './useDiscovery'

const PAGE_SIZE = 24

const discoverySortOptions: { value: DiscoverySort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'name', label: 'Name A-Z' },
  { value: 'price_asc', label: 'Price low to high' },
  { value: 'price_desc', label: 'Price high to low' },
]

function parseSort(value: string | null): DiscoverySort {
  return discoverySortOptions.some((option) => option.value === value)
    ? (value as DiscoverySort)
    : 'newest'
}

function parsePage(value: string | null): number {
  const parsed = Number.parseInt(value ?? '0', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

function displayPrice(product: DiscoveryProduct): string {
  return product.minVariantPriceMinor !== null && product.minVariantPriceMinor < product.priceMinor
    ? `From ${formatKes(product.minVariantPriceMinor)}`
    : formatKes(product.priceMinor)
}

function availabilityText(product: DiscoveryProduct): string | null {
  if (product.isOutOfStock) return 'Out of stock'
  if (product.quantityOnHand !== null) return `${product.quantityOnHand} available`
  return null
}

export function DiscoverPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab: DiscoveryTab = searchParams.get('tab') === 'shops' ? 'shops' : 'products'
  const query = searchParams.get('q') ?? ''
  const platformCategoryId = searchParams.get('category')
  const sort = parseSort(searchParams.get('sort'))
  const page = parsePage(searchParams.get('page'))
  const [searchInput, setSearchInput] = useState(query)

  useEffect(() => {
    setSearchInput(query)
  }, [query])

  const [browseToolsOpen, setBrowseToolsOpen] = useState(() => Boolean(query.trim()))
  useEffect(() => {
    if (query.trim() || platformCategoryId || sort !== 'newest') {
      setBrowseToolsOpen(true)
    }
  }, [query, platformCategoryId, sort])

  const platformCategoriesQuery = usePlatformCategories()
  const productsQuery = useDiscoveryProducts({
    search: query,
    platformCategoryId,
    sort,
    page,
    pageSize: PAGE_SIZE,
    enabled: tab === 'products',
  })
  const shopsQuery = useDiscoveryShops({
    search: query,
    page,
    pageSize: PAGE_SIZE,
    enabled: tab === 'shops',
  })

  const products = productsQuery.data?.products ?? []
  const shops = shopsQuery.data?.shops ?? []
  const totalCount = tab === 'products'
    ? productsQuery.data?.totalCount ?? 0
    : shopsQuery.data?.totalCount ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const imageUrlsQuery = useSignedImageUrls(
    products.map((product) => product.primaryImagePath ?? '').filter(Boolean),
  )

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
    updateParams({ q: null, category: null, sort: null, page: null })
  }

  const activeQuery = tab === 'products' ? productsQuery : shopsQuery
  const hasActiveFilters = Boolean(query.trim() || (tab === 'products' && (platformCategoryId || sort !== 'newest')))

  return (
    <div>
      <header className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-dark">Tokologue discovery</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink md:text-4xl">
          Find products and shops
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted md:text-base">
          Browse published shops and products.
        </p>
      </header>

      <nav aria-label="Discovery" className="mt-7 flex flex-wrap gap-2">
        <Link
          to={`/discover?${paramsWith({ tab: null, page: null }).toString()}`}
          aria-current={tab === 'products' ? 'page' : undefined}
          className={`inline-flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-semibold transition ${
            tab === 'products'
              ? 'bg-brand text-white shadow-soft'
              : 'border border-line bg-white text-ink hover:bg-canvas'
          }`}
        >
          Products
        </Link>
        <Link
          to={`/discover?${paramsWith({ tab: 'shops', page: null }).toString()}`}
          aria-current={tab === 'shops' ? 'page' : undefined}
          className={`inline-flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-semibold transition ${
            tab === 'shops'
              ? 'bg-brand text-white shadow-soft'
              : 'border border-line bg-white text-ink hover:bg-canvas'
          }`}
        >
          Shops
        </Link>
      </nav>

      <details
        open={browseToolsOpen}
        onToggle={(event) => setBrowseToolsOpen(event.currentTarget.open)}
        className="mt-5 rounded-2xl border border-line bg-white shadow-soft"
      >
        <summary className="flex min-h-11 cursor-pointer items-center px-4 py-1 text-sm font-semibold text-ink">
          Browse tools
        </summary>
        <div className="space-y-3 px-4 pb-4">
      <form onSubmit={handleSearch} role="search" className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div>
          <label className={labelClasses} htmlFor="discovery-search">
            {tab === 'products' ? 'Search products and shops' : 'Search shops'}
          </label>
          <div className="relative">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="discovery-search"
              type="search"
              className={`${inputClasses} pl-9`}
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder={tab === 'products' ? 'Search products or shop names' : 'Search shop names or descriptions'}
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

      {tab === 'products' ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClasses} htmlFor="discovery-category">Category</label>
            <select
              id="discovery-category"
              className={inputClasses}
              value={platformCategoryId ?? ''}
              onChange={(event) => updateParams({ category: event.target.value ? event.target.value : null, page: null })}
            >
              <option value="">All categories</option>
              {(platformCategoriesQuery.data ?? []).map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClasses} htmlFor="discovery-sort">Sort by</label>
            <select
              id="discovery-sort"
              className={inputClasses}
              value={sort}
              onChange={(event) => updateParams({ sort: event.target.value === 'newest' ? null : event.target.value, page: null })}
            >
              {discoverySortOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>
        </div>
      ) : null}
        </div>
      </details>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted" role="status">
          {activeQuery.isLoading
            ? tab === 'products' ? 'Loading productsâ€¦' : 'Loading shopsâ€¦'
            : totalCount === 1
              ? tab === 'products' ? '1 product' : '1 shop'
              : tab === 'products' ? `${totalCount} products` : `${totalCount} shops`}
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

      {activeQuery.isError ? (
        <section className="mt-4 rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
          <h2 className="text-lg font-semibold text-ink">
            {tab === 'products' ? 'Products could not be loaded' : 'Shops could not be loaded'}
          </h2>
          <p className="mt-2 text-sm text-muted">Please try again.</p>
          <p className={`${errorClasses} mt-4`}>
            {getProductErrorMessage(activeQuery.error, 'Discovery could not be loaded.')}
          </p>
          <button
            type="button"
            onClick={() => void activeQuery.refetch()}
            className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
          >
            Try again
          </button>
        </section>
      ) : activeQuery.isLoading ? (
        <div role="status" aria-label={tab === 'products' ? 'Loading products' : 'Loading shops'} className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} aria-hidden="true" className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
              <div className="aspect-[4/3] animate-tk-pulse bg-line" />
              <div className="space-y-2 p-4">
                <div className="h-4 w-2/3 animate-tk-pulse rounded bg-line" />
                <div className="h-3 w-1/3 animate-tk-pulse rounded bg-line" />
              </div>
            </div>
          ))}
        </div>
      ) : tab === 'products' ? (
        products.length === 0 ? (
          <p className="mt-4 rounded-xl bg-white px-4 py-8 text-center text-sm text-muted shadow-soft">
            {hasActiveFilters
              ? 'No published products match your search.'
              : 'No published products are available yet.'}
          </p>
        ) : (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
            {products.map((product) => {
              const imageUrl = product.primaryImagePath
                ? imageUrlsQuery.data?.[product.primaryImagePath]
                : undefined
              const availability = availabilityText(product)
              return (
                <li key={product.id}>
                  <article className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
                    <Link
                      to={publicProductPath(product.shopSlug, product.id)}
                      state={{ fromDiscovery: searchParams.toString() ? `/discover?${searchParams.toString()}` : '/discover' }}
                      className="group block"
                    >
                      <div className="aspect-[4/3] bg-canvas">
                        {imageUrl ? (
                          <img src={imageUrl} alt={product.title} className="h-full w-full object-cover" loading="lazy" />
                        ) : (
                          <div className="flex h-full items-center justify-center text-muted">
                            <ImageOff size={24} aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      <div className="p-4 pb-2">
                        <h2 className="font-medium text-ink group-hover:text-brand-dark">{product.title}</h2>
                        <p className="mt-1 text-sm font-semibold text-ink">{displayPrice(product)}</p>
                        <p className="mt-1 text-xs text-muted">
                          {[product.platformCategoryName, product.variantCount > 0 ? 'Options available' : null]
                            .filter(Boolean)
                            .join(' Â· ')}
                        </p>
                        {product.shopIsExpired ? (
                          <p className="mt-1 text-xs font-medium text-amber-800">Shop not accepting orders</p>
                        ) : null}
                        {availability ? (
                          <p className={`mt-1 text-xs font-medium ${availability === 'Out of stock' ? 'text-red-700' : 'text-green-700'}`}>
                            {availability}
                          </p>
                        ) : null}
                      </div>
                    </Link>
                    <p className="px-4 pb-4 text-xs text-muted">
                      at{' '}
                      <Link to={publicShopPath(product.shopSlug)} className="font-semibold text-brand-dark hover:underline">
                        {product.shopName}
                      </Link>
                    </p>
                  </article>
                </li>
              )
            })}
          </ul>
        )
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
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-semibold text-brand-dark" aria-hidden="true">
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
          isFetching={activeQuery.isFetching}
          onPrevious={() => updateParams({ page: page === 1 ? null : String(page - 1) })}
          onNext={() => updateParams({ page: String(page + 1) })}
        />
      ) : null}
    </div>
  )
}
