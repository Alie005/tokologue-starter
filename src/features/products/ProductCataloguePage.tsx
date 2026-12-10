import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ImageOff, LayoutGrid, LayoutList, Package, Plus, Search } from 'lucide-react'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import { useSellerAccounts } from '../shops/useSellerAccounts'
import { useShops } from '../shops/useShops'
import {
  catalogueSortOptions,
  productStatusClasses,
  productStatusLabels,
  slugifyCategoryName,
} from './catalogue'
import { formatKes } from './money'
import { ProductForm, type ProductFormValues } from './ProductForm'
import { getProductErrorMessage } from './productErrors'
import {
  useCreateShopCategory,
  useDeleteShopCategory,
  usePlatformCategories,
  useShopCategories,
  useUpdateShopCategory,
} from './useCategories'
import {
  useCreateProduct,
  useSellerCatalogue,
  useSignedImageUrls,
} from './useProducts'
import type { CatalogueSort, ProductStatus, ShopCategory } from './types'

const PAGE_SIZE = 24

function CategoryPanel({ shopId }: { shopId: string }) {
  const categoriesQuery = useShopCategories(shopId)
  const createCategory = useCreateShopCategory()
  const updateCategory = useUpdateShopCategory()
  const deleteCategory = useDeleteShopCategory()
  const [editing, setEditing] = useState<ShopCategory | null>(null)
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [description, setDescription] = useState('')
  const [sortOrder, setSortOrder] = useState('0')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const resetForm = () => {
    setEditing(null)
    setName('')
    setSlug('')
    setSlugEdited(false)
    setDescription('')
    setSortOrder('0')
  }

  const startEdit = (category: ShopCategory) => {
    setEditing(category)
    setName(category.name)
    setSlug(category.slug)
    setSlugEdited(true)
    setDescription(category.description ?? '')
    setSortOrder(String(category.sortOrder))
    setError(null)
    setMessage(null)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setMessage(null)
    const parsedSort = Number.parseInt(sortOrder, 10)
    if (!name.trim()) {
      setError('Enter a category name.')
      return
    }
    if (!slug.trim() || slugifyCategoryName(slug) !== slug.trim()) {
      setError('Use a URL slug with lowercase letters, numbers, and hyphens, such as "home-goods".')
      return
    }
    if (!Number.isInteger(parsedSort) || parsedSort < 0) {
      setError('Sort order must be a whole number of 0 or more.')
      return
    }
    try {
      if (editing) {
        await updateCategory.mutateAsync({
          categoryId: editing.id,
          shopId,
          name,
          slug,
          description: description.trim() ? description : null,
          sortOrder: parsedSort,
          isActive: editing.isActive,
        })
        setMessage(`Category “${name.trim()}” saved.`)
      } else {
        await createCategory.mutateAsync({
          shopId,
          name,
          slug,
          description: description.trim() ? description : null,
          sortOrder: parsedSort,
        })
        setMessage(`Category “${name.trim()}” created.`)
      }
      resetForm()
    } catch (mutationError) {
      setError(getProductErrorMessage(mutationError, 'Could not save this category.'))
    }
  }

  const toggleActive = async (category: ShopCategory) => {
    setError(null)
    setMessage(null)
    try {
      await updateCategory.mutateAsync({
        categoryId: category.id,
        shopId,
        name: category.name,
        slug: category.slug,
        description: category.description,
        sortOrder: category.sortOrder,
        isActive: !category.isActive,
      })
    } catch (mutationError) {
      setError(getProductErrorMessage(mutationError, 'Could not update this category.'))
    }
  }

  const remove = async (category: ShopCategory) => {
    setError(null)
    setMessage(null)
    try {
      await deleteCategory.mutateAsync({ categoryId: category.id })
      setMessage(`Category “${category.name}” deleted.`)
      if (editing?.id === category.id) resetForm()
    } catch (mutationError) {
      setError(
        getProductErrorMessage(
          mutationError,
          'This category is used by products and cannot be deleted. Deactivate it instead.',
        ),
      )
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="shop-categories-heading">
      <h2 id="shop-categories-heading" className="text-lg font-semibold text-ink">
        Shop categories
      </h2>
      <p className="mt-1 text-sm text-muted">
        Categories belong to this shop only. Products keep working if a category is deactivated.
      </p>

      {categoriesQuery.isLoading ? (
        <p className="mt-4 text-sm text-muted" role="status">Loading categories…</p>
      ) : categoriesQuery.isError ? (
        <p role="alert" className={`${errorClasses} mt-4`}>
          {getProductErrorMessage(categoriesQuery.error, 'Could not load categories.')}
        </p>
      ) : (categoriesQuery.data ?? []).length === 0 ? (
        <p className="mt-4 rounded-xl bg-canvas px-4 py-3 text-sm text-muted">No shop categories yet.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
          {(categoriesQuery.data ?? []).map((category) => (
            <li key={category.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium text-ink">
                  {category.name}
                  {!category.isActive ? (
                    <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      Inactive
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-muted">/{category.slug}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => startEdit(category)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas">
                  Edit
                </button>
                <button type="button" onClick={() => void toggleActive(category)} disabled={updateCategory.isPending} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas disabled:opacity-60">
                  {category.isActive ? 'Deactivate' : 'Activate'}
                </button>
                <button type="button" onClick={() => void remove(category)} disabled={deleteCategory.isPending} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-3 border-t border-line pt-5">
        <p className="text-sm font-semibold text-ink">{editing ? 'Edit category' : 'Create category'}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClasses} htmlFor="category-name">Name</label>
            <input
              id="category-name"
              className={inputClasses}
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                if (!slugEdited) setSlug(slugifyCategoryName(event.target.value))
              }}
              placeholder="e.g. Home goods"
              maxLength={80}
              required
            />
          </div>
          <div>
            <label className={labelClasses} htmlFor="category-slug">URL slug</label>
            <input
              id="category-slug"
              className={inputClasses}
              value={slug}
              onChange={(event) => {
                setSlugEdited(true)
                setSlug(event.target.value)
              }}
              placeholder="home-goods"
              required
            />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
          <div>
            <label className={labelClasses} htmlFor="category-description">Description (optional)</label>
            <input
              id="category-description"
              className={inputClasses}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div>
            <label className={labelClasses} htmlFor="category-sort">Sort order</label>
            <input
              id="category-sort"
              className={inputClasses}
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value)}
              inputMode="numeric"
            />
          </div>
        </div>
        {error ? <p role="alert" className={errorClasses}>{error}</p> : null}
        {message ? <p role="status" className="text-sm font-medium text-green-700">{message}</p> : null}
        <div className="flex gap-2">
          <button type="submit" disabled={createCategory.isPending || updateCategory.isPending} className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
            {editing ? 'Save category' : 'Create category'}
          </button>
          {editing ? (
            <button type="button" onClick={resetForm} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas">
              Cancel edit
            </button>
          ) : null}
        </div>
      </form>
    </section>
  )
}

export function ProductCataloguePage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const sellerAccountsQuery = useSellerAccounts()
  const sellerAccounts = sellerAccountsQuery.data ?? []
  const initialAccountId = searchParams.get('accountId') ?? ''
  const initialShopId = searchParams.get('shopId') ?? ''
  const [selectedAccountId, setSelectedAccountId] = useState(initialAccountId)
  const activeAccountId = sellerAccounts.some((account) => account.id === selectedAccountId)
    ? selectedAccountId
    : sellerAccounts[0]?.id ?? ''
  const shopsQuery = useShops(activeAccountId)
  const shops = shopsQuery.data ?? []
  const [selectedShopId, setSelectedShopId] = useState(initialShopId)
  const activeShop = shops.find((shop) => shop.id === selectedShopId) ?? shops[0] ?? null
  const activeShopId = activeShop?.id ?? ''

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<ProductStatus | 'all'>('all')
  const [platformCategoryId, setPlatformCategoryId] = useState<string | null>(null)
  const [shopCategoryId, setShopCategoryId] = useState<string | null>(null)
  const [sort, setSort] = useState<CatalogueSort>('newest')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [page, setPage] = useState(0)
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
  const totalCount = catalogueQuery.data?.totalCount ?? 0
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

  useEffect(() => {
    const next = new URLSearchParams(searchParams)
    if (activeAccountId) next.set('accountId', activeAccountId)
    if (activeShopId) next.set('shopId', activeShopId)
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAccountId, activeShopId])

  const resetPage = () => setPage(0)

  const hasActiveFilters =
    search.trim() !== '' || statusFilter !== 'all' || platformCategoryId !== null || shopCategoryId !== null

  const detailHref = (productId: string) =>
    `${import.meta.env.BASE_URL}workspace/products/${productId}`

  const handleCreate = async (values: ProductFormValues) => {
    setCreateError(null)
    try {
      const created = await createProduct.mutateAsync({ shopId: activeShopId, ...values })
      navigate(`/workspace/products/${created.id}`, { replace: true })
    } catch (mutationError) {
      setCreateError(getProductErrorMessage(mutationError, 'Could not create this product.'))
    }
  }

  const productsCountLabel = useMemo(
    () => (totalCount === 1 ? '1 product' : `${totalCount} products`),
    [totalCount],
  )

  return (
    <main className="min-h-screen bg-canvas px-5 py-8 text-ink md:px-9">
      <div className="mx-auto max-w-6xl">
        <a href={`${import.meta.env.BASE_URL}workspace`} className="text-sm font-semibold text-brand-dark hover:underline">
          ← Back to workspace
        </a>
        <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">Seller catalogue</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">Products</h1>
            <p className="mt-1 text-sm text-muted">
              Manage the catalogue for one shop at a time. Prices are in KES.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCreateError(null)
              setShowCreateForm((open) => !open)
            }}
            disabled={!activeShopId}
            className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Plus size={16} /> {showCreateForm ? 'Close form' : 'Create product'}
          </button>
        </div>

        <section className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-label="Catalogue shop selectors">
          {sellerAccountsQuery.isLoading ? (
            <p className="text-sm text-muted" role="status">Loading your seller account…</p>
          ) : sellerAccountsQuery.isError ? (
            <p role="alert" className={errorClasses}>
              {getProductErrorMessage(sellerAccountsQuery.error, 'Could not load your seller account.')}
            </p>
          ) : sellerAccounts.length === 0 ? (
            <p className="text-sm text-muted">No seller account is available. Create one from the workspace first.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClasses} htmlFor="catalogue-account">Seller account</label>
                <select
                  id="catalogue-account"
                  className={inputClasses}
                  value={activeAccountId}
                  onChange={(event) => {
                    setSelectedAccountId(event.target.value)
                    setSelectedShopId('')
                    resetPage()
                  }}
                >
                  {sellerAccounts.map((account) => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClasses} htmlFor="catalogue-shop">Shop</label>
                {shopsQuery.isLoading ? (
                  <p className="py-2.5 text-sm text-muted" role="status">Loading shops…</p>
                ) : shops.length === 0 ? (
                  <p className="py-2.5 text-sm text-muted">
                    No shops yet.{' '}
                    <a href={`${import.meta.env.BASE_URL}workspace`} className="font-semibold text-brand-dark underline">
                      Create a shop in the workspace
                    </a>
                  </p>
                ) : (
                  <select
                    id="catalogue-shop"
                    className={inputClasses}
                    value={activeShopId}
                    onChange={(event) => {
                      setSelectedShopId(event.target.value)
                      setShopCategoryId(null)
                      resetPage()
                    }}
                  >
                    {shops.map((shop) => (
                      <option key={shop.id} value={shop.id}>
                        {shop.name} ({shop.status.replace('_', ' ')})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          )}
          {activeShop ? (
            <p className="mt-3 text-xs text-muted">
              Showing products for <span className="font-semibold text-ink">{activeShop.name}</span> only.
              {' '}Publication requires this shop to be Published.
            </p>
          ) : null}
        </section>

        {activeShopId ? (
          <>
            {showCreateForm ? (
              <section className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="create-product-heading">
                <h2 id="create-product-heading" className="mb-4 text-lg font-semibold text-ink">
                  Create a product in {activeShop?.name}
                </h2>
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
              </section>
            ) : null}

            <div className="mt-6">
              <CategoryPanel shopId={activeShopId} />
            </div>

            <section className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="catalogue-heading">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 id="catalogue-heading" className="text-lg font-semibold text-ink">Catalogue</h2>
                  <p className="text-sm text-muted">{productsCountLabel}</p>
                </div>
                <div className="flex gap-2" role="group" aria-label="Catalogue view">
                  <button
                    type="button"
                    aria-pressed={view === 'grid'}
                    onClick={() => setView('grid')}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold ${view === 'grid' ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line text-ink hover:bg-canvas'}`}
                  >
                    <LayoutGrid size={15} /> Grid
                  </button>
                  <button
                    type="button"
                    aria-pressed={view === 'list'}
                    onClick={() => setView('list')}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold ${view === 'list' ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line text-ink hover:bg-canvas'}`}
                  >
                    <LayoutList size={15} /> List
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-[1.4fr_repeat(4,1fr)]">
                <div className="relative">
                  <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <label className="sr-only" htmlFor="catalogue-search">Search products</label>
                  <input
                    id="catalogue-search"
                    type="search"
                    className={`${inputClasses} pl-9`}
                    placeholder="Search title, description, category, variant"
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value)
                      resetPage()
                    }}
                  />
                </div>
                <div>
                  <label className="sr-only" htmlFor="catalogue-status">Status</label>
                  <select
                    id="catalogue-status"
                    className={inputClasses}
                    value={statusFilter}
                    onChange={(event) => {
                      setStatusFilter(event.target.value as ProductStatus | 'all')
                      resetPage()
                    }}
                  >
                    <option value="all">All statuses</option>
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                    <option value="hidden">Hidden</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div>
                  <label className="sr-only" htmlFor="catalogue-platform-category">Platform category</label>
                  <select
                    id="catalogue-platform-category"
                    className={inputClasses}
                    value={platformCategoryId ?? ''}
                    onChange={(event) => {
                      setPlatformCategoryId(event.target.value || null)
                      resetPage()
                    }}
                  >
                    <option value="">Platform: all</option>
                    {(platformCategoriesQuery.data ?? []).map((category) => (
                      <option key={category.id} value={category.id}>{category.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="sr-only" htmlFor="catalogue-shop-category">Shop category</label>
                  <select
                    id="catalogue-shop-category"
                    className={inputClasses}
                    value={shopCategoryId ?? ''}
                    onChange={(event) => {
                      setShopCategoryId(event.target.value || null)
                      resetPage()
                    }}
                  >
                    <option value="">Shop: all</option>
                    {(shopCategoriesQuery.data ?? []).map((category) => (
                      <option key={category.id} value={category.id}>{category.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="sr-only" htmlFor="catalogue-sort">Sort</label>
                  <select
                    id="catalogue-sort"
                    className={inputClasses}
                    value={sort}
                    onChange={(event) => {
                      setSort(event.target.value as CatalogueSort)
                      resetPage()
                    }}
                  >
                    {catalogueSortOptions.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {catalogueQuery.isLoading ? (
                <p className="mt-6 rounded-xl bg-canvas px-4 py-6 text-sm text-muted" role="status">Loading products…</p>
              ) : catalogueQuery.isError ? (
                <div className="mt-6">
                  <p role="alert" className={errorClasses}>
                    {getProductErrorMessage(catalogueQuery.error, 'Could not load products.')}
                  </p>
                  <button type="button" onClick={() => void catalogueQuery.refetch()} disabled={catalogueQuery.isFetching} className="mt-3 rounded-xl border border-line px-4 py-2 text-sm font-medium text-muted hover:bg-canvas disabled:opacity-60">
                    {catalogueQuery.isFetching ? 'Retrying…' : 'Retry'}
                  </button>
                </div>
              ) : products.length === 0 ? (
                <div className="mt-6 rounded-xl bg-canvas px-4 py-8 text-center">
                  <Package className="mx-auto text-muted" size={28} aria-hidden="true" />
                  <p className="mt-2 font-medium text-ink">
                    {hasActiveFilters ? 'No products match your search or filters.' : 'No products in this shop yet.'}
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    {hasActiveFilters
                      ? 'Try a different search term or clear the filters.'
                      : 'Create your first product to start building this catalogue.'}
                  </p>
                  {!hasActiveFilters ? (
                    <button type="button" onClick={() => setShowCreateForm(true)} className="mt-4 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">
                      Create a product
                    </button>
                  ) : null}
                </div>
              ) : view === 'grid' ? (
                <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {products.map((product) => {
                    const imageUrl = product.primaryImagePath
                      ? imageUrlsQuery.data?.[product.primaryImagePath]
                      : undefined
                    return (
                      <li key={product.id} className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
                        <a href={detailHref(product.id)} className="block">
                          <div className="aspect-[4/3] bg-canvas">
                            {imageUrl ? (
                              <img src={imageUrl} alt={product.title} className="h-full w-full object-cover" loading="lazy" />
                            ) : (
                              <div className="flex h-full items-center justify-center text-muted">
                                <ImageOff size={28} aria-hidden="true" />
                              </div>
                            )}
                          </div>
                          <div className="p-4">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="font-semibold text-ink">{product.title}</h3>
                              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${productStatusClasses[product.status]}`}>
                                {productStatusLabels[product.status]}
                              </span>
                            </div>
                            <p className="mt-1 text-sm font-medium text-brand-dark">{formatKes(product.priceMinor)}</p>
                            <p className="mt-1 text-xs text-muted">
                              {[product.shopCategoryName, product.platformCategoryName].filter(Boolean).join(' · ') || 'No category'}
                            </p>
                            <p className="mt-2 text-xs text-muted">
                              {product.imageCount} {product.imageCount === 1 ? 'image' : 'images'} ·{' '}
                              {product.variantCount} {product.variantCount === 1 ? 'variant' : 'variants'}
                            </p>
                          </div>
                        </a>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <ul className="mt-6 divide-y divide-line rounded-xl border border-line">
                  {products.map((product) => {
                    const imageUrl = product.primaryImagePath
                      ? imageUrlsQuery.data?.[product.primaryImagePath]
                      : undefined
                    return (
                      <li key={product.id}>
                        <a href={detailHref(product.id)} className="flex items-center gap-4 px-4 py-3 hover:bg-canvas">
                          <span className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-canvas">
                            {imageUrl ? (
                              <img src={imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                            ) : (
                              <span className="flex h-full items-center justify-center text-muted"><ImageOff size={18} aria-hidden="true" /></span>
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold text-ink">{product.title}</span>
                            <span className="block text-xs text-muted">
                              {[product.shopCategoryName, product.platformCategoryName].filter(Boolean).join(' · ') || 'No category'}
                              {' · '}{product.imageCount} images · {product.variantCount} variants
                            </span>
                          </span>
                          <span className="shrink-0 text-sm font-medium text-brand-dark">{formatKes(product.priceMinor)}</span>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${productStatusClasses[product.status]}`}>
                            {productStatusLabels[product.status]}
                          </span>
                        </a>
                      </li>
                    )
                  })}
                </ul>
              )}

              {totalCount > PAGE_SIZE ? (
                <div className="mt-6 flex items-center justify-between">
                  <p className="text-sm text-muted">Page {page + 1} of {Math.ceil(totalCount / PAGE_SIZE)}</p>
                  <div className="flex gap-2">
                    <button type="button" disabled={page <= 0 || catalogueQuery.isFetching} onClick={() => setPage((current) => Math.max(0, current - 1))} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-50">
                      Previous
                    </button>
                    <button type="button" disabled={(page + 1) * PAGE_SIZE >= totalCount || catalogueQuery.isFetching} onClick={() => setPage((current) => current + 1)} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-50">
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </section>
          </>
        ) : shopsQuery.isSuccess && shops.length === 0 ? null : (
          <p className="mt-6 text-sm text-muted" role="status">Select a shop to manage its catalogue.</p>
        )}
      </div>
    </main>
  )
}
