import { useEffect, useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { Search, Store, Truck } from 'lucide-react'
import { ErrorState } from '../../components/feedback/ErrorState'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { orderStatusLabels } from '../../lib/copy'
import { formatKes } from '../products/money'
import { CataloguePagination } from '../products/CataloguePagination'
import {
  ORDER_STATUSES,
  formatOrderDateTime,
  getSellerOrderErrorMessage,
  type FulfillmentMethod,
  type OrderStatus,
} from './sellerOrders'
import {
  useSellerManageableShops,
  useSellerOrderCounts,
  useSellerOrderCountsAll,
  useSellerOrders,
  useSellerOrdersAll,
} from './useSellerOrders'

const PAGE_SIZE = 20

function parseStatus(value: string | null): OrderStatus | null {
  return value !== null && (ORDER_STATUSES as string[]).includes(value)
    ? (value as OrderStatus)
    : null
}

function parseFulfillment(value: string | null): FulfillmentMethod | null {
  return value === 'delivery' || value === 'collection' ? value : null
}

export function SellerOrdersPage() {
  const { shopId: routeShopId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()

  // Seller-wide route (/workspace/orders) has no shop in the path; the
  // optional ?shop= filter (or legacy ?shopId=) narrows it to one shop.
  const isSellerWide = routeShopId === ''
  const shopParam = searchParams.get('shop') ?? searchParams.get('shopId')
  const selectedShopId: string | null = isSellerWide
    ? shopParam !== null && shopParam !== 'all' && shopParam !== ''
      ? shopParam
      : null
    : routeShopId

  const status = parseStatus(searchParams.get('status'))
  const fulfillment = parseFulfillment(searchParams.get('fulfillment'))
  const query = searchParams.get('q') ?? ''
  const fromDate = searchParams.get('from') ?? ''
  const toDate = searchParams.get('to') ?? ''
  const page = Math.max(0, Math.floor(Number(searchParams.get('page') ?? '0') || 0))

  const [searchInput, setSearchInput] = useState(query)
  useEffect(() => {
    setSearchInput(query)
  }, [query])

  useEffect(() => {
    if (searchInput === query) return
    const timer = setTimeout(() => {
      updateParams({ q: searchInput.trim() === '' ? null : searchInput.trim(), page: null })
    }, 400)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput, query])

  function updateParams(patch: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === '') next.delete(key)
      else next.set(key, value)
    }
    setSearchParams(next, { replace: true })
  }

  const sharedFilters = {
    status,
    fulfillmentMethod: fulfillment,
    search: query,
    submittedFrom: fromDate ? new Date(`${fromDate}T00:00:00`).toISOString() : null,
    submittedTo: toDate ? new Date(`${toDate}T23:59:59.999`).toISOString() : null,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
  }

  const shopOrdersQuery = useSellerOrders({ shopId: routeShopId, ...sharedFilters })
  const allOrdersQuery = useSellerOrdersAll({
    shopId: selectedShopId,
    ...sharedFilters,
    enabled: isSellerWide,
  })
  const shopCountsQuery = useSellerOrderCounts(routeShopId)
  const allCountsQuery = useSellerOrderCountsAll(selectedShopId, isSellerWide)
  const ordersQuery = isSellerWide ? allOrdersQuery : shopOrdersQuery
  const countsQuery = isSellerWide ? allCountsQuery : shopCountsQuery
  const counts = countsQuery.data ?? {}
  const pendingCount = counts.pending ?? 0

  const items = ordersQuery.data?.items ?? []
  const totalCount = ordersQuery.data?.totalCount ?? 0
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const hasFilters =
    status !== null ||
    fulfillment !== null ||
    query !== '' ||
    fromDate !== '' ||
    toDate !== '' ||
    (isSellerWide && selectedShopId !== null)
  const totalOrdersKnown = Object.values(counts).reduce<number>((sum, value) => sum + (value ?? 0), 0)

  const returnTo = `${location.pathname}${searchParams.toString() ? `?${searchParams.toString()}` : ''}`

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Orders</h2>
          <p className="mt-1 text-sm text-muted">
            {isSellerWide && selectedShopId === null
              ? 'New customer orders from all your shops, newest first.'
              : 'New customer orders for this shop, newest first.'}
          </p>
        </div>

        {/* Order summary strip */}
        <section
          aria-label="Order summary"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-4 shadow-soft sm:flex-row sm:items-center"
        >
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Pending</p>
            <p className={`text-sm font-semibold ${pendingCount > 0 ? 'text-amber-800' : 'text-ink'}`}>
              {pendingCount}
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Requiring attention</p>
            <p className="text-sm font-semibold text-ink">
              {((counts.pending ?? 0) + (counts.cancellation_requested ?? 0)) || 0}
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Cancelled</p>
            <p className="text-sm font-semibold text-ink">{counts.cancelled ?? 0}</p>
          </div>
        </section>
      </div>

      <div className="mt-5 flex flex-col gap-3">
        <div className="relative">
          <Search
            size={18}
            strokeWidth={1.8}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search order reference, customer name, WhatsApp number, or product"
            aria-label="Search orders"
            className="min-h-11 w-full rounded-xl border border-line bg-white py-2 pl-10 pr-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
          />
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by status">
          <button
            type="button"
            aria-pressed={status === null}
            onClick={() => updateParams({ status: null, page: null })}
            className={`min-h-11 shrink-0 rounded-full border px-3.5 py-2 text-sm font-semibold transition ${
              status === null
                ? 'border-brand bg-brand-soft text-brand-dark'
                : 'border-line bg-white text-muted hover:text-ink'
            }`}
          >
            All statuses
          </button>
          {ORDER_STATUSES.map((candidate) => {
            const count = counts[candidate]
            const active = status === candidate
            return (
              <button
                key={candidate}
                type="button"
                aria-pressed={active}
                onClick={() => updateParams({ status: active ? null : candidate, page: null })}
                className={`min-h-11 shrink-0 rounded-full border px-3.5 py-2 text-sm font-semibold transition ${
                  active
                    ? 'border-brand bg-brand-soft text-brand-dark'
                    : 'border-line bg-white text-muted hover:text-ink'
                }`}
              >
                {orderStatusLabels[candidate]}
                {count !== undefined ? ` (${count})` : ''}
              </button>
            )
          })}
        </div>

        <div className={`grid gap-3 ${isSellerWide ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
          {isSellerWide ? (
            <SellerWideShopFilter
              value={selectedShopId ?? 'all'}
              onChange={(value) => updateParams({ shop: value === 'all' ? null : value, shopId: null, page: null })}
            />
          ) : null}
          <label className="block text-sm font-medium">
            Fulfilment
            <select
              value={fulfillment ?? ''}
              onChange={(event) =>
                updateParams({ fulfillment: event.target.value === '' ? null : event.target.value, page: null })
              }
              className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
            >
              <option value="">All fulfilment methods</option>
              <option value="delivery">Delivery</option>
              <option value="collection">Collection</option>
            </select>
          </label>
          <label className="block text-sm font-medium">
            From
            <input
              type="date"
              value={fromDate}
              onChange={(event) => updateParams({ from: event.target.value || null, page: null })}
              className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
            />
          </label>
          <label className="block text-sm font-medium">
            To
            <input
              type="date"
              value={toDate}
              onChange={(event) => updateParams({ to: event.target.value || null, page: null })}
              className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
            />
          </label>
        </div>
      </div>

      <div className="mt-5">
        {ordersQuery.isLoading ? (
          <div role="status" aria-label="Loading orders" className="space-y-3">
            {[0, 1, 2].map((index) => (
              <div key={index} className="h-24 animate-tk-pulse rounded-2xl bg-line" aria-hidden="true" />
            ))}
          </div>
        ) : ordersQuery.isError ? (
          <div className="mx-auto max-w-md py-4">
            <ErrorState
              title="Could not load orders"
              message={getSellerOrderErrorMessage(ordersQuery.error, 'Your orders could not be loaded. Please try again.')}
              onRetry={() => void ordersQuery.refetch()}
            />
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-white px-5 py-10 text-center">
            <p className="text-base font-semibold">
              {hasFilters ? 'No orders match your filters' : 'No orders yet'}
            </p>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted">
              {hasFilters
                ? 'Try a different status, date range, or search term.'
                : isSellerWide
                  ? 'When a customer places an order in any of your shops, it will appear here for you to accept or reject.'
                  : 'When a customer places an order in this shop, it will appear here for you to accept or reject.'}
            </p>
            {hasFilters ? (
              <button
                type="button"
                onClick={() => setSearchParams({}, { replace: true })}
                className="mt-4 min-h-11 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold hover:bg-canvas"
              >
                Clear filters
              </button>
            ) : totalOrdersKnown > 0 ? (
              <button
                type="button"
                onClick={() => updateParams({ status: 'pending' })}
                className="mt-4 min-h-11 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold hover:bg-canvas"
              >
                Show pending orders
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <ul className="space-y-3">
              {items.map((order) => (
                <li key={order.orderId}>
                  <Link
                    to={`/workspace/shops/${order.shopId}/orders/${order.orderId}`}
                    state={{ ordersReturnTo: returnTo }}
                    className="block rounded-2xl border border-line bg-white p-4 transition hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold tracking-tight">{order.orderReference}</span>
                      <StatusBadge kind="order" status={order.status} />
                    </div>
                    <p className="mt-1.5 text-sm text-muted">
                      {order.customerName} · {order.itemCount} {order.itemCount === 1 ? 'item' : 'items'}
                    </p>
                    {isSellerWide ? <p className="mt-0.5 text-sm text-muted">{order.shopName}</p> : null}
                    <p className="mt-0.5 text-sm text-muted">WhatsApp {order.customerWhatsapp}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      <span className="font-semibold">{formatKes(order.totalMinor)}</span>
                      <span className="inline-flex items-center gap-1.5 text-muted">
                        {order.fulfillmentMethod === 'delivery' ? (
                          <Truck size={16} strokeWidth={1.8} aria-hidden="true" />
                        ) : (
                          <Store size={16} strokeWidth={1.8} aria-hidden="true" />
                        )}
                        {order.fulfillmentMethod === 'delivery' ? 'Delivery' : 'Collection'}
                      </span>
                      <span className="text-muted">{formatOrderDateTime(order.submittedAt)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            {totalPages > 1 ? (
              <CataloguePagination
                page={page}
                totalPages={totalPages}
                isFetching={ordersQuery.isFetching}
                showPageIndicator={true}
                onPrevious={() => updateParams({ page: page > 0 ? String(page - 1) : null })}
                onNext={() => updateParams({ page: String(page + 1) })}
              />
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}

function SellerWideShopFilter({
  value,
  onChange,
}: {
  value: string
  onChange: (value: string) => void
}) {
  const shopsQuery = useSellerManageableShops()
  return (
    <label className="block text-sm font-medium">
      Shop
      <select
        aria-label="Filter by shop"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
      >
        <option value="all">All shops</option>
        {(shopsQuery.data ?? []).map((shop) => (
          <option key={shop.id} value={shop.id}>
            {shop.name}
          </option>
        ))}
      </select>
    </label>
  )
}
