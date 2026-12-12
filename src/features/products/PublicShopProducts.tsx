import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ImageOff, LayoutGrid, LayoutList, Search } from 'lucide-react'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import { catalogueSortOptions } from './catalogue'
import { formatKes } from './money'
import { publicAvailabilityLabel } from './inventory'
import { usePublicAvailability } from './useInventory'
import { getProductErrorMessage } from './productErrors'
import { usePlatformCategories } from './useCategories'
import { usePublicCatalogue, useSignedImageUrls } from './useProducts'
import { publicProductPath } from '../shops/publicShopUrl'
import type { CatalogueSort } from './types'

const PAGE_SIZE = 24

export function PublicShopProducts({ slug }: { slug: string }) {
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<CatalogueSort>('newest')
  const [platformCategoryId, setPlatformCategoryId] = useState<string | null>(null)
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [page, setPage] = useState(0)

  const platformCategoriesQuery = usePlatformCategories()
  const catalogueQuery = usePublicCatalogue(slug, {
    search,
    platformCategoryId,
    sort,
    page,
    pageSize: PAGE_SIZE,
  })
  const products = catalogueQuery.data?.products ?? []
  const availabilityQuery = usePublicAvailability(slug)
  const availabilityByProduct = new Map(
    (availabilityQuery.data ?? [])
      .filter((row) => row.variantId === null)
      .map((row) => [row.productId, row] as const),
  )
  const totalCount = catalogueQuery.data?.totalCount ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const imageUrlsQuery = useSignedImageUrls(
    products.map((product) => product.primaryImagePath ?? '').filter(Boolean),
  )

  const resetPage = () => setPage(0)

  const displayPrice = (priceMinor: number, minVariantPriceMinor: number | null) =>
    minVariantPriceMinor !== null && minVariantPriceMinor < priceMinor
      ? `From ${formatKes(minVariantPriceMinor)}`
      : formatKes(priceMinor)

  return (
    <section className="mt-8" aria-labelledby="shop-products-heading">
      <h2 id="shop-products-heading" className="text-lg font-semibold">Products</h2>

      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div>
          <label className={labelClasses} htmlFor="public-product-search">Search products</label>
          <div className="relative">
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="public-product-search"
              type="search"
              className={`${inputClasses} pl-9`}
              value={search}
              onChange={(event) => { setSearch(event.target.value); resetPage() }}
              placeholder="Search this shop's products"
            />
          </div>
        </div>
        <div>
          <label className={labelClasses} htmlFor="public-product-sort">Sort by</label>
          <select
            id="public-product-sort"
            className={inputClasses}
            value={sort}
            onChange={(event) => { setSort(event.target.value as CatalogueSort); resetPage() }}
          >
            {catalogueSortOptions.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClasses} htmlFor="public-product-category">Category</label>
          <select
            id="public-product-category"
            className={inputClasses}
            value={platformCategoryId ?? ''}
            onChange={(event) => {
              setPlatformCategoryId(event.target.value ? event.target.value : null)
              resetPage()
            }}
          >
            <option value="">All categories</option>
            {(platformCategoriesQuery.data ?? []).map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between">
        <p className="text-sm text-muted">
          {catalogueQuery.isLoading
            ? 'Loading productsâ€¦'
            : totalCount === 1
              ? '1 product'
              : `${totalCount} products`}
        </p>
        <div className="flex gap-1" role="group" aria-label="Product layout">
          <button
            type="button"
            aria-pressed={view === 'grid'}
            onClick={() => setView('grid')}
            className={`rounded-lg border p-2 ${view === 'grid' ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line text-muted hover:bg-canvas'}`}
          >
            <LayoutGrid size={15} />
          </button>
          <button
            type="button"
            aria-pressed={view === 'list'}
            onClick={() => setView('list')}
            className={`rounded-lg border p-2 ${view === 'list' ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line text-muted hover:bg-canvas'}`}
          >
            <LayoutList size={15} />
          </button>
        </div>
      </div>

      {catalogueQuery.isError ? (
        <p role="alert" className={`${errorClasses} mt-4`}>
          {getProductErrorMessage(catalogueQuery.error, 'Products could not be loaded.')}
        </p>
      ) : catalogueQuery.isLoading ? (
        <div role="status" aria-label="Loading products" className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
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
      ) : products.length === 0 ? (
        <p className="mt-4 rounded-xl bg-canvas px-4 py-6 text-sm text-muted">
          {search.trim() || platformCategoryId
            ? 'No products match your search in this shop.'
            : 'This shop has no published products yet.'}
        </p>
      ) : view === 'grid' ? (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          {products.map((product) => {
            const imageUrl = product.primaryImagePath
              ? imageUrlsQuery.data?.[product.primaryImagePath]
              : undefined
            return (
              <li key={product.id}>
                <Link to={publicProductPath(slug, product.id)} className="group block overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
                  <div className="aspect-[4/3] bg-canvas">
                    {imageUrl ? (
                      <img src={imageUrl} alt={product.title} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <div className="flex h-full items-center justify-center text-muted"><ImageOff size={24} aria-hidden="true" /></div>
                    )}
                  </div>
                  <div className="p-4">
                    <p className="font-medium text-ink group-hover:text-brand-dark">{product.title}</p>
                    <p className="mt-1 text-sm font-semibold text-ink">
                      {displayPrice(product.priceMinor, product.minVariantPriceMinor)}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {[product.platformCategoryName, product.shopCategoryName].filter(Boolean).join(' · ')}
                      {product.variantCount > 0 ? ' · Options available' : ''}
                    </p>
                    {(() => {
                      const label = publicAvailabilityLabel(availabilityByProduct.get(product.id))
                      return label ? (
                        <p className={`mt-1 text-xs font-medium ${label === 'Out of stock' ? 'text-red-700' : 'text-green-700'}`}>
                          {label}
                        </p>
                      ) : null
                    })()}
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      ) : (
        <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-white shadow-soft">
          {products.map((product) => {
            const imageUrl = product.primaryImagePath
              ? imageUrlsQuery.data?.[product.primaryImagePath]
              : undefined
            return (
              <li key={product.id}>
                <Link to={publicProductPath(slug, product.id)} className="group flex items-center gap-4 p-4">
                  <span className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-canvas">
                    {imageUrl ? (
                      <img src={imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <span className="flex h-full items-center justify-center text-muted"><ImageOff size={18} aria-hidden="true" /></span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink group-hover:text-brand-dark">{product.title}</span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {[product.platformCategoryName, product.shopCategoryName].filter(Boolean).join(' · ')}
                      {product.variantCount > 0 ? ' · Options available' : ''}
                      {(() => {
                        const label = publicAvailabilityLabel(availabilityByProduct.get(product.id))
                        return label ? ` · ${label}` : ''
                      })()}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-ink">
                    {displayPrice(product.priceMinor, product.minVariantPriceMinor)}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}

      {totalPages > 1 ? (
        <div className="mt-5 flex items-center justify-between">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => setPage((current) => Math.max(0, current - 1))}
            className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-40"
          >
            Previous
          </button>
          <p className="text-sm text-muted">Page {page + 1} of {totalPages}</p>
          <button
            type="button"
            disabled={page >= totalPages - 1}
            onClick={() => setPage((current) => Math.min(totalPages - 1, current + 1))}
            className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-40"
          >
            Next
          </button>
        </div>
      ) : null}
    </section>
  )
}
