import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { LayoutGrid, LayoutList, Plus } from 'lucide-react'
import { Drawer } from '../../components/ui/Drawer'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { SkeletonCard } from '../../components/feedback/Skeleton'
import { useToast } from '../../components/feedback/toast-context'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { useSellerAccounts } from '../shops/useSellerAccounts'
import { useShop, useShops } from '../shops/useShops'
import { catalogueSortOptions } from './catalogue'
import { CategoryPanel } from './CategoryPanel'
import { CatalogueFilters } from './CatalogueFilters'
import { CataloguePagination } from './CataloguePagination'
import { CatalogueShopSelectors } from './CatalogueShopSelectors'
import { ProductForm, type ProductFormValues } from './ProductForm'
import { getProductErrorMessage } from './productErrors'
import { SellerProductCard, SellerProductRow } from './SellerProductListItem'
import { usePlatformCategories, useShopCategories } from './useCategories'
import { stockSummaryForProduct } from './inventory'
import { useShopInventory } from './useInventory'
import { useCreateProduct, useSellerCatalogue, useSignedImageUrls } from './useProducts'
import type { CatalogueSort, ProductStatus } from './types'

const PAGE_SIZE = 24
const STATUSES: ProductStatus[] = ['draft', 'published', 'hidden', 'archived']

function parseStatus(value: string | null): ProductStatus | 'all' {
  return value && (STATUSES as string[]).includes(value) ? (value as ProductStatus) : 'all'
}

function parseSort(value: string | null): CatalogueSort {
  return catalogueSortOptions.some((option) => option.value === value)
    ? (value as CatalogueSort)
    : 'newest'
}

function parsePage(value: string | null): number {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 0
}

export function ProductCataloguePage() {
  const navigate = useNavigate()
  const toast = useToast()
  const { shopId: paramShopId = '' } = useParams()
  const isScoped = Boolean(paramShopId)
  const [searchParams, setSearchParams] = useSearchParams()

  const sellerAccountsQuery = useSellerAccounts()
  const sellerAccounts = sellerAccountsQuery.data ?? []
  const [selectedAccountId, setSelectedAccountId] = useState(searchParams.get('accountId') ?? '')
  const activeAccountId = sellerAccounts.some((account) => account.id === selectedAccountId)
    ? selectedAccountId
    : sellerAccounts[0]?.id ?? ''
  const shopsQuery = useShops(activeAccountId)
  const shops = shopsQuery.data ?? []
  const paramShopQuery = useShop(paramShopId)
  const [selectedShopId, setSelectedShopId] = useState(searchParams.get('shopId') ?? '')
  const listedActiveShop = shops.find((shop) => shop.id === selectedShopId) ?? shops[0] ?? null
  const activeShop = isScoped
    ? paramShopQuery.data ?? shops.find((shop) => shop.id === paramShopId) ?? null
    : listedActiveShop
  const activeShopId = isScoped ? paramShopId : activeShop?.id ?? ''

  // Filter state lives in the URL so links are shareable and Back restores them.
  const [searchInput, setSearchInput] = useState(searchParams.get('q') ?? '')
  const [search, setSearch] = useState(searchParams.get('q') ?? '')
  const [statusFilter, setStatusFilter] = useState<ProductStatus | 'all'>(() => parseStatus(searchParams.get('status')))
  const [platformCategoryId, setPlatformCategoryId] = useState<string | null>(searchParams.get('pc') || null)
  const [shopCategoryId, setShopCategoryId] = useState<string | null>(searchParams.get('sc') || null)
  const [sort, setSort] = useState<CatalogueSort>(() => parseSort(searchParams.get('sort')))
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [catalogueOpen, setCatalogueOpen] = useState(true)
  const [page, setPage] = useState(() => parsePage(searchParams.get('page')))
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  const platformCategoriesQuery = usePlatformCategories()
  const shopCategoriesQuery = useShopCategories(activeShopId)
  const catalogueQuery = useSellerCatalogue(activeShopId, {
    search,
    status: statusFilter,
    platformCategoryId,
    shopCategoryId,
    sort,
    page,
    pageSize: PAGE_SIZE,
  })
  const products = catalogueQuery.data?.products ?? []
  const shopInventoryQuery = useShopInventory(activeShopId)
  const shopInventoryItems = shopInventoryQuery.data ?? []
  const totalCount = catalogueQuery.data?.totalCount ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const imageUrlsQuery = useSignedImageUrls(
    products.map((product) => product.primaryImagePath ?? '').filter(Boolean),
  )
  const createProduct = useCreateProduct()

  useEffect(() => {
    if (activeAccountId && activeAccountId !== selectedAccountId) {
      setSelectedAccountId(activeAccountId)
    }
  }, [activeAccountId, selectedAccountId])

  useEffect(() => {
    if (activeShop && activeShop.id !== selectedShopId) {
      setSelectedShopId(activeShop.id)
    }
  }, [activeShop, selectedShopId])

  // Debounce the search box into the committed query (300 ms).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput)
      setPage(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  // Sync filter state to the URL (replace, so Back stays clean).
  useEffect(() => {
    const next = new URLSearchParams()
    if (!isScoped) {
      if (activeAccountId) next.set('accountId', activeAccountId)
      if (activeShopId) next.set('shopId', activeShopId)
    }
    if (search.trim()) next.set('q', search.trim())
    if (statusFilter !== 'all') next.set('status', statusFilter)
    if (platformCategoryId) next.set('pc', platformCategoryId)
    if (shopCategoryId) next.set('sc', shopCategoryId)
    if (sort !== 'newest') next.set('sort', sort)
    if (page > 0) next.set('page', String(page))
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, statusFilter, platformCategoryId, shopCategoryId, sort, page, activeAccountId, activeShopId, isScoped])

  const resetPage = () => setPage(0)
  const hasActiveFilters =
    search.trim() !== '' || statusFilter !== 'all' || platformCategoryId !== null || shopCategoryId !== null

  const clearFilters = () => {
    setSearchInput('')
    setSearch('')
    setStatusFilter('all')
    setPlatformCategoryId(null)
    setShopCategoryId(null)
    setSort('newest')
    setPage(0)
  }

  const handleCreate = async (values: ProductFormValues) => {
    setCreateError(null)
    try {
      const created = await createProduct.mutateAsync({ shopId: activeShopId, ...values })
      toast.success('Product created as a draft.')
      navigate(`/workspace/shops/${activeShopId}/products/${created.id}/details`, { replace: true })
    } catch (mutationError) {
      setCreateError(getProductErrorMessage(mutationError, 'Could not create this product.'))
    }
  }

  const productHref = (productId: string) => `/workspace/shops/${activeShopId}/products/${productId}`
  const createButton = (
    <button
      type="button"
      onClick={() => {
        setCreateError(null)
        setShowCreateForm(true)
      }}
      disabled={!activeShopId}
      className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
    >
      <Plus size={16} aria-hidden="true" /> Create product
    </button>
  )

  return (
    <div className={isScoped ? '' : 'mx-auto w-full max-w-6xl'}>
      {!isScoped ? (
        <>
          <Breadcrumbs items={[{ label: 'Home', href: '/workspace' }, { label: 'Products' }]} />
          <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">Seller catalogue</p>
              <h1 className="mt-1 text-3xl font-semibold tracking-tight">Products</h1>
              <p className="mt-1 text-sm text-muted">Manage the catalogue for one shop at a time. Prices are in KES.</p>
            </div>
            {createButton}
          </div>
        </>
      ) : (
        <div className="mb-5 flex items-center justify-between gap-3">
          <p className="text-sm text-muted">
            Showing products for <span className="font-semibold text-ink">{activeShop?.name ?? 'this shop'}</span> only.
          </p>
          {createButton}
        </div>
      )}

      {!isScoped ? (
        <CatalogueShopSelectors
          isLoading={sellerAccountsQuery.isLoading}
          isError={sellerAccountsQuery.isError}
          error={sellerAccountsQuery.error}
          sellerAccounts={sellerAccounts}
          activeAccountId={activeAccountId}
          onAccountChange={(accountId) => { setSelectedAccountId(accountId); setSelectedShopId(""); resetPage() }}
          shopsLoading={shopsQuery.isLoading}
          shops={shops}
          activeShopId={activeShopId}
          onShopChange={(shopId) => { setSelectedShopId(shopId); setShopCategoryId(null); resetPage() }}
          activeShop={activeShop}
        />
      ) : null}

      {activeShopId ? (
        <>
          <Drawer open={showCreateForm} title={`New product in ${activeShop?.name ?? 'this shop'}`} onClose={() => setShowCreateForm(false)}>
            <ProductForm
              platformCategories={platformCategoriesQuery.data ?? []}
              shopCategories={shopCategoriesQuery.data ?? []}
              submitLabel="Create draft product"
              isSaving={createProduct.isPending}
              error={createError}
              onSubmit={(values) => void handleCreate(values)}
              onCancel={() => setShowCreateForm(false)}
            />
            <p className="mt-3 text-xs text-muted">
              New products start as drafts and are not visible to shoppers until you publish them.
            </p>
          </Drawer>

          <div className="mt-6">
            <CategoryPanel shopId={activeShopId} />
          </div>

          <section className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="catalogue-heading">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                aria-expanded={catalogueOpen}
                aria-controls="product-catalogue-panel"
                onClick={() => setCatalogueOpen((current) => !current)}
                className="flex min-h-11 items-center justify-between gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <span>
                  <span id="catalogue-heading" className="block text-lg font-semibold text-ink">Catalogue</span>
                  <span className="block text-sm text-muted" aria-live="polite">
                    {catalogueQuery.isLoading ? 'Loading products…' : totalCount === 1 ? '1 product' : `${totalCount} products`}
                  </span>
                </span>
                <span className={`shrink-0 text-muted transition-transform ${catalogueOpen ? 'rotate-180' : ''}`} aria-hidden="true">▾</span>
              </button>
              <div className="flex gap-2" role="group" aria-label="Catalogue view">
                <button
                  type="button"
                  aria-pressed={view === 'grid'}
                  onClick={() => setView('grid')}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold ${view === 'grid' ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line text-ink hover:bg-canvas'}`}
                >
                  <LayoutGrid size={15} aria-hidden="true" /> Grid
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'list'}
                  onClick={() => setView('list')}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold ${view === 'list' ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line text-ink hover:bg-canvas'}`}
                >
                  <LayoutList size={15} aria-hidden="true" /> List
                </button>
              </div>
            </div>

            <div id="product-catalogue-panel" hidden={!catalogueOpen}>
            <CatalogueFilters
              searchInput={searchInput}
              onSearchInputChange={setSearchInput}
              statusFilter={statusFilter}
              onStatusFilterChange={(v) => { setStatusFilter(v); resetPage() }}
              platformCategoryId={platformCategoryId}
              onPlatformCategoryChange={(v) => { setPlatformCategoryId(v); resetPage() }}
              shopCategoryId={shopCategoryId}
              onShopCategoryChange={(v) => { setShopCategoryId(v); resetPage() }}
              sort={sort}
              onSortChange={(v) => { setSort(v); resetPage() }}
              platformCategories={platformCategoriesQuery.data ?? []}
              shopCategories={shopCategoriesQuery.data ?? []}
            />

            {catalogueQuery.isLoading ? (
              <div role="status" aria-label="Loading products" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2, 3, 4, 5].map((index) => (
                  <SkeletonCard key={index} />
                ))}
              </div>
            ) : catalogueQuery.isError ? (
              <div className="mt-6">
                <ErrorState
                  title="Couldn’t load products"
                  message={getProductErrorMessage(catalogueQuery.error, 'Could not load products.')}
                  onRetry={() => void catalogueQuery.refetch()}
                />
              </div>
            ) : products.length === 0 ? (
              <div className="mt-6">
                <EmptyState
                  title={hasActiveFilters ? 'No products match your search or filters.' : 'No products in this shop yet.'}
                  description={
                    hasActiveFilters
                      ? 'Try a different search term or clear the filters.'
                      : 'Create your first product to start building this catalogue.'
                  }
                  action={
                    hasActiveFilters ? (
                      <button type="button" onClick={clearFilters} className="inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas">
                        Clear filters
                      </button>
                    ) : (
                      createButton
                    )
                  }
                />
              </div>
            ) : view === 'grid' ? (
              <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {products.map((product) => (
                  <SellerProductCard
                    key={product.id}
                    product={product}
                    href={productHref(product.id)}
                    imageUrl={product.primaryImagePath ? imageUrlsQuery.data?.[product.primaryImagePath] : undefined}
                    stockSummary={stockSummaryForProduct(shopInventoryItems, product.id)}
                  />
                ))}
              </ul>
            ) : (
              <ul className="mt-6 divide-y divide-line rounded-xl border border-line">
                {products.map((product) => (
                  <SellerProductRow
                    key={product.id}
                    product={product}
                    href={productHref(product.id)}
                    imageUrl={product.primaryImagePath ? imageUrlsQuery.data?.[product.primaryImagePath] : undefined}
                    stockSummary={stockSummaryForProduct(shopInventoryItems, product.id)}
                  />
                ))}
              </ul>
            )}

            {totalPages > 1 ? (
              <CataloguePagination
                page={page}
                totalPages={totalPages}
                isFetching={catalogueQuery.isFetching}
                showPageIndicator={true}
                onPrevious={() => setPage((current) => Math.max(0, current - 1))}
                onNext={() => setPage((current) => current + 1)}
              />
            ) : null}
            </div>
          </section>
        </>
      ) : shopsQuery.isSuccess && shops.length === 0 ? null : (
        <p className="mt-6 text-sm text-muted" role="status">Select a shop to manage its catalogue.</p>
      )}
    </div>
  )
}
