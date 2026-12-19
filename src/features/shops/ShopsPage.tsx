import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Plus, Search } from 'lucide-react'
import { Drawer } from '../../components/ui/Drawer'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageHeader } from '../../components/ui/PageHeader'
import { SkeletonCard } from '../../components/feedback/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { inputClasses } from '../auth/styles'
import { CataloguePagination } from '../products/CataloguePagination'
import { ShopCreationForm } from './ShopCreationForm'
import { useSellerAccounts } from './useSellerAccounts'
import { useShops, type ShopRecord } from './useShops'
import { useSellerOrderCounts } from '../orders/useSellerOrders'

const PAGE_SIZE = 20

function matchesSearch(shop: ShopRecord, search: string): boolean {
  const term = search.trim().toLowerCase()
  return !term || shop.name.toLowerCase().includes(term) || shop.slug.toLowerCase().includes(term)
}

function ShopCard({ shop }: { shop: ShopRecord }) {
  const countsQuery = useSellerOrderCounts(shop.id)
  const pendingCount = countsQuery.data?.pending ?? 0

  return (
    <li className="flex min-w-0 flex-col rounded-2xl border border-line bg-white p-5 shadow-soft">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 truncate text-lg font-semibold text-ink">
          <Link
            to={`/workspace/shops/${shop.id}`}
            className="rounded-sm hover:text-brand-dark hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {shop.name}
          </Link>
        </h2>
        <StatusBadge kind="shop" status={shop.status} />
      </div>
      {shop.description ? (
        <p className="mt-2 line-clamp-2 text-sm leading-5 text-muted">{shop.description}</p>
      ) : null}
      <div className="mt-3 flex min-w-0 items-center gap-2 text-xs text-muted">
        <span className="text-sm font-semibold text-ink">{pendingCount}</span>
        <span>pending orders</span>
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-5">
        <Link
          to={`/workspace/shops/${shop.id}`}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-dark"
        >
          Open shop <ArrowRight size={15} aria-hidden="true" />
        </Link>
        {shop.fulfillmentMethods && (shop.fulfillmentMethods.collection || shop.fulfillmentMethods.delivery) ? (
          <ul aria-label="Fulfillment methods" className="flex flex-wrap gap-1.5 justify-end">
            {shop.fulfillmentMethods.collection ? (
              <li className="rounded-full border border-line bg-brand-soft px-2.5 py-1 text-[11px] font-semibold text-brand-dark">Collection</li>
            ) : null}
            {shop.fulfillmentMethods.delivery ? (
              <li className="rounded-full border border-line bg-brand-soft px-2.5 py-1 text-[11px] font-semibold text-brand-dark">Delivery</li>
            ) : null}
          </ul>
        ) : null}
      </div>
    </li>
  )
}

export function ShopsPage() {
  const { data: sellerAccounts = [], isLoading: accountsLoading } = useSellerAccounts()
  const activeAccountId = sellerAccounts[0]?.id ?? ''
  const shopsQuery = useShops(activeAccountId)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [isCreatingShop, setIsCreatingShop] = useState(false)

  const visibleShops = useMemo(
    () => (shopsQuery.data ?? []).filter((shop) => shop.status !== 'deleted' && matchesSearch(shop, search)),
    [search, shopsQuery.data],
  )
  const totalCount = visibleShops.length
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const pageShops = visibleShops.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const hasSearch = search.trim().length > 0

  const resetPage = () => setPage(0)

  return (
    <div>
      <PageHeader
        title="Shops"
        description="Each shop has its own products, link and visibility."
        actions={
          <button
            type="button"
            onClick={() => setIsCreatingShop(true)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark sm:text-sm"
          >
            <Plus size={17} aria-hidden="true" /> Create a shop
          </button>
        }
      />

      <Drawer open={isCreatingShop} title="Create a shop" onClose={() => setIsCreatingShop(false)}>
        <ShopCreationForm sellerAccounts={sellerAccounts} onClose={() => setIsCreatingShop(false)} />
      </Drawer>

      {sellerAccounts.length === 0 && !accountsLoading ? (
        <ErrorState title="No seller account available" message="No seller account is available to list shops." />
      ) : (
        <>
          <div className="relative mb-6">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <label className="sr-only" htmlFor="shop-list-search">Search shops by name or URL slug</label>
            <input
              id="shop-list-search"
              type="search"
              className={`${inputClasses} pl-9`}
              placeholder="Search shops by name or URL slug"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                resetPage()
              }}
              disabled={shopsQuery.isLoading || shopsQuery.isError}
            />
          </div>

          {!shopsQuery.isLoading && !shopsQuery.isError && visibleShops.length > 0 ? (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted" role="status">
                {totalCount === 1 ? '1 shop' : `${totalCount} shops`}
              </p>
              <div className="flex items-center gap-3">
                {totalPages > 1 ? (
                  <p className="text-sm text-muted" role="status">
                    Page {page + 1} of {totalPages}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {shopsQuery.isLoading ? (
            <div role="status" aria-label="Loading shops" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : shopsQuery.isError ? (
            <ErrorState
              title="Couldn’t load your shops"
              message={shopsQuery.error instanceof Error ? shopsQuery.error.message : 'Could not load shops for this seller account.'}
              onRetry={() => void shopsQuery.refetch()}
            />
          ) : visibleShops.length === 0 ? (
            hasSearch ? (
              <EmptyState
                title={`No shops match “${search.trim()}”`}
                description="Try a different search term."
                action={(
                  <button type="button" onClick={() => { setSearch(''); resetPage() }} className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas">
                    Clear search
                  </button>
                )}
              />
            ) : (
              <EmptyState
                title="No shops yet"
                description="Create your first shop to start selling. It begins as a draft — only you can see it until you publish."
                action={(
                  <button type="button" onClick={() => setIsCreatingShop(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">
                    <Plus size={16} aria-hidden="true" /> Create a shop
                  </button>
                )}
              />
            )
          ) : (
            <section aria-label="Shop results and pagination" className="rounded-2xl border border-line p-4 sm:p-6">
              <ul className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {pageShops.map((shop) => (
                  <ShopCard key={shop.id} shop={shop} />
                ))}
              </ul>

              {totalPages > 1 ? (
                <CataloguePagination
                  page={page}
                  totalPages={totalPages}
                  isFetching={shopsQuery.isFetching}
                  onPrevious={() => setPage((current) => Math.max(0, current - 1))}
                  onNext={() => setPage((current) => Math.min(totalPages - 1, current + 1))}
                />
              ) : null}
            </section>
          )}
        </>
      )}
    </div>
  )
}
