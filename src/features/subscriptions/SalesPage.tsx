import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { useToast } from '../../components/feedback/toast-context'
import { formatKes } from '../products/money'
import { useSellerAccounts } from '../shops/useSellerAccounts'
import { formatBillingDate } from './billing'
import {
  dateInputToIso,
  useExportSalesCsv,
  useSalesLedger,
  useSalesSummary,
} from './useSales'
import { useBillingShops, useRetentionOverview, useSnapshotJobs } from './useSubscriptions'

const STATUS_OPTIONS = [
  '',
  'pending',
  'accepted',
  'processing',
  'ready_for_collection',
  'out_for_delivery',
  'completed',
  'cancelled',
  'rejected',
  'cancellation_requested',
] as const

const PAGE_SIZE = 25

export function SalesPage() {
  const toast = useToast()
  const { data: sellerAccounts = [] } = useSellerAccounts()
  const account = sellerAccounts[0] ?? null
  const accountId = account?.id ?? ''

  const [shopId, setShopId] = useState('')
  const [status, setStatus] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [offset, setOffset] = useState(0)
  const [salesSection, setSalesSection] = useState<'by-shop' | 'cleaning' | 'ledger' | null>(null)

  const filters = useMemo(
    () => ({
      shopId: shopId || null,
      status: status || null,
      fromIso: dateInputToIso(fromDate, false),
      toIso: dateInputToIso(toDate, true),
    }),
    [shopId, status, fromDate, toDate],
  )

  const shops = useBillingShops(accountId)
  const summary = useSalesSummary(accountId, filters)
  const ledger = useSalesLedger(accountId, filters, offset, PAGE_SIZE)
  const exportCsv = useExportSalesCsv()
  const retentionOverview = useRetentionOverview(accountId)
  const snapshotJobs = useSnapshotJobs(accountId)

  const retentionRows = retentionOverview.data ?? []
  const summaryRows = summary.data ?? []
  const totals = useMemo(
    () =>
      summaryRows.reduce(
        (acc, row) => ({
          orders: acc.orders + row.orderCount,
          items: acc.items + row.itemQuantity,
          gross: acc.gross + row.grossMinor,
          completed: acc.completed + row.completedGrossMinor,
        }),
        { orders: 0, items: 0, gross: 0, completed: 0 },
      ),
    [summaryRows],
  )

  function resetOffset<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value)
      setOffset(0)
    }
  }

  async function downloadCsv() {
    try {
      const csv = await exportCsv.mutateAsync({ sellerAccountId: accountId, filters })
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'tokologue-sales-export.csv'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      toast.success('Sales CSV downloaded.')
    } catch {
      toast.error('The CSV export could not be generated.')
    }
  }

  const ledgerRows = ledger.data ?? []
  const snapshotList = snapshotJobs.data ?? []

  // Paginate snapshots: 5 per page
  const [snapshotPage, setSnapshotPage] = useState(1)
  const snapshotPageSize = 5
  const snapshotTotalPages = Math.max(1, Math.ceil(snapshotList.length / snapshotPageSize))
  const paginatedSnapshots = snapshotList.slice((snapshotPage - 1) * snapshotPageSize, snapshotPage * snapshotPageSize)

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Sales records"
        description="Every order across your shops, with month-to-date figures for the selected period. Exports include customer contact details for your own records."
        actions={
          <Button onClick={() => void downloadCsv()} isPending={exportCsv.isPending} pendingLabel="Preparing CSV…">
            <Download size={17} aria-hidden="true" className="mr-2" /> Export CSV
          </Button>
        }
      />

      {/* Simplified filters: no enclosing card, no redundant labels */}
      <section aria-label="Sales filters" className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <select
          aria-label="Shop"
          value={shopId}
          onChange={(event) => resetOffset(setShopId)(event.target.value)}
          className="min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
        >
          <option value="">All shops</option>
          {(shops.data ?? []).map((shop) => (
            <option key={shop.shopId} value={shop.shopId}>
              {shop.shopName}
            </option>
          ))}
        </select>
        <select
          aria-label="Order status"
          value={status}
          onChange={(event) => resetOffset(setStatus)(event.target.value)}
          className="min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
        >
          {STATUS_OPTIONS.map((value) => (
            <option key={value || 'all'} value={value}>
              {value === '' ? 'All statuses' : value.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label="From date"
          value={fromDate}
          onChange={(event) => resetOffset(setFromDate)(event.target.value)}
          className="min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
        />
        <input
          type="date"
          aria-label="To date"
          value={toDate}
          onChange={(event) => resetOffset(setToDate)(event.target.value)}
          className="min-h-11 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
        />
      </section>

      {summary.isError ? (
        <ErrorState
          title="Sales summary could not be loaded"
          message="Your sales figures could not be loaded right now."
          onRetry={() => void summary.refetch()}
        />
      ) : (
        <section aria-label="Sales totals" className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Orders</p>
            <p className="mt-2 text-2xl font-semibold text-ink">{summary.isLoading ? '…' : totals.orders}</p>
          </div>
          <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Items sold</p>
            <p className="mt-2 text-2xl font-semibold text-ink">{summary.isLoading ? '…' : totals.items}</p>
          </div>
          <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Order value</p>
            <p className="mt-2 text-2xl font-semibold text-ink">{summary.isLoading ? '…' : formatKes(totals.gross)}</p>
          </div>
          <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Completed value</p>
            <p className="mt-2 text-2xl font-semibold text-ink">{summary.isLoading ? '…' : formatKes(totals.completed)}</p>
          </div>
        </section>
      )}

      {/* Sales by shop - collapsible */}
      <section
        aria-label="Sales by shop"
        className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
      >
        <h2>
          <button
            type="button"
            aria-expanded={salesSection === 'by-shop'}
            aria-controls="sales-by-shop-panel"
            onClick={() => setSalesSection((current) => (current === 'by-shop' ? null : 'by-shop'))}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left text-base font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Sales by shop
            <span
              className={`shrink-0 text-muted transition-transform ${salesSection === 'by-shop' ? 'rotate-180' : ''}`}
              aria-hidden="true"
            >
              ▾
            </span>
          </button>
        </h2>
        <div id="sales-by-shop-panel" hidden={salesSection !== 'by-shop'}>
          <div className="mt-3">
            {summaryRows.length === 0 && !summary.isLoading ? (
              <p className="text-sm text-muted">No sales in this period yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
                      <th scope="col" className="py-2 pr-4 font-semibold">Shop</th>
                      <th scope="col" className="py-2 pr-4 font-semibold">Orders</th>
                      <th scope="col" className="py-2 pr-4 font-semibold">Items</th>
                      <th scope="col" className="py-2 pr-4 font-semibold">Order value</th>
                      <th scope="col" className="py-2 pr-4 font-semibold">Completed</th>
                      <th scope="col" className="py-2 font-semibold">Cancelled / rejected</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaryRows.map((row) => (
                      <tr key={row.shopId} className="border-b border-line/70 last:border-0">
                        <td className="py-2.5 pr-4 font-medium text-ink">{row.shopName}</td>
                        <td className="py-2.5 pr-4 text-muted">{row.orderCount}</td>
                        <td className="py-2.5 pr-4 text-muted">{row.itemQuantity}</td>
                        <td className="py-2.5 pr-4 text-muted">{formatKes(row.grossMinor)}</td>
                        <td className="py-2.5 pr-4 text-muted">{formatKes(row.completedGrossMinor)}</td>
                        <td className="py-2.5 text-muted">
                          {row.cancelledCount} / {row.rejectedCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}
            </div>
          </div>
      </section>

      {/* Order-record cleaning - collapsible */}
      <section
        aria-label="Order-record cleaning"
        className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
      >
        <h2>
          <button
            type="button"
            aria-expanded={salesSection === 'cleaning'}
            aria-controls="order-record-cleaning-panel"
            onClick={() => setSalesSection((current) => (current === 'cleaning' ? null : 'cleaning'))}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left text-base font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Order-record cleaning
            <span
              className={`shrink-0 text-muted transition-transform ${salesSection === 'cleaning' ? 'rotate-180' : ''}`}
              aria-hidden="true"
            >
              ▾
            </span>
          </button>
        </h2>
        <div id="order-record-cleaning-panel" hidden={salesSection !== 'cleaning'}>
          <div className="mt-3">
            <p className="mt-1 text-sm leading-6 text-muted">
              Detailed order records are snapshotted and cleaned on the monthly cycle (1st day of every month).
              Standard monthly cleaning is free. Keeping a shop&rsquo;s records longer costs KES 50 per shop for
              each additional month, on top of the shop subscription. Configure durations in Billing when you
              buy or renew a plan.
            </p>

            {retentionOverview.isError ? (
              <p role="alert" className="mt-3 text-sm font-medium text-red-700">
                The cleaning schedule could not be loaded.{' '}
                <button type="button" className="font-semibold underline" onClick={() => void retentionOverview.refetch()}>
                  Try again
                </button>
              </p>
            ) : retentionOverview.isLoading ? (
              <p className="mt-3 text-sm text-muted">Loading cleaning schedule…</p>
            ) : retentionRows.length === 0 ? (
              <p className="mt-3 text-sm text-muted">No shops yet.</p>
            ) : (
              <>
                <div className="mt-3 hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
                        <th scope="col" className="py-2 pr-4 font-semibold">Due date</th>
                        <th scope="col" className="py-2 pr-4 font-semibold">Shop name</th>
                        <th scope="col" className="py-2 pr-4 font-semibold">Extended plan duration</th>
                        <th scope="col" className="py-2 pr-4 font-semibold">Payment status</th>
                        <th scope="col" className="py-2 font-semibold">Amount due</th>
                      </tr>
                    </thead>
                    <tbody>
                      {retentionRows.map((row) => (
                        <tr key={row.shopId} className="border-b border-line/70 last:border-0">
                          <td className="whitespace-nowrap py-2.5 pr-4 text-muted">{formatBillingDate(row.dueDate)}</td>
                          <td className="py-2.5 pr-4 font-medium text-ink">{row.shopName}</td>
                          <td className="py-2.5 pr-4 text-muted">
                            {row.durationMonths === 1 ? 'Monthly' : `${row.durationMonths} months`}
                          </td>
                          <td className="py-2.5 pr-4 text-muted">{row.paymentStatus}</td>
                          <td className="whitespace-nowrap py-2.5 font-medium text-ink">{formatKes(row.amountDueMinor)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="mt-3 divide-y divide-line md:hidden">
                  {retentionRows.map((row) => (
                    <li key={row.shopId} className="py-3 text-sm">
                      <p className="font-semibold text-ink">{row.shopName}</p>
                      <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 text-muted">
                        <dt className="text-xs uppercase tracking-wide">Due date</dt>
                        <dd>{formatBillingDate(row.dueDate)}</dd>
                        <dt className="text-xs uppercase tracking-wide">Duration</dt>
                        <dd>{row.durationMonths === 1 ? 'Monthly' : `${row.durationMonths} months`}</dd>
                        <dt className="text-xs uppercase tracking-wide">Payment status</dt>
                        <dd>{row.paymentStatus}</dd>
                        <dt className="text-xs uppercase tracking-wide">Amount due</dt>
                        <dd className="font-medium text-ink">{formatKes(row.amountDueMinor)}</dd>
                      </dl>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {/* Snapshot history: paginated table */}
            <h3 className="mt-6 text-sm font-semibold text-ink">Snapshot history</h3>
            <p className="mt-0.5 text-sm text-muted">
              Monthly snapshots of your order records. Shops with extended retention get weekly snapshots. Each
              execution creates a new history record; previous snapshots are never overwritten.
            </p>
            {paginatedSnapshots.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No snapshots yet.</p>
            ) : (
              <div className="space-y-4">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
                        <th scope="col" className="py-2 pr-4 font-semibold">Plan date</th>
                        <th scope="col" className="py-2 pr-4 font-semibold">Cleaning date</th>
                        <th scope="col" className="py-2 pr-4 font-semibold">Plan duration</th>
                        <th scope="col" className="py-2 pr-4 font-semibold">Shop</th>
                        <th scope="col" className="py-2 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedSnapshots.map((job) => {
                        const shop = (shops.data ?? []).find((candidate) => candidate.shopId === job.shopId)
                        return (
                          <tr key={job.id} className="border-b border-line/70 last:border-0">
                            <td className="whitespace-nowrap py-2.5 pr-4 text-muted">{formatBillingDate(job.periodStart)}</td>
                            <td className="whitespace-nowrap py-2.5 pr-4 text-muted">{formatBillingDate(job.periodEnd)}</td>
                            <td className="py-2.5 pr-4 text-muted">{job.frequency}</td>
                            <td className="py-2.5 pr-4 text-muted">{shop ? shop.shopName : '—'}</td>
                            <td className="py-2.5 pr-4 text-muted">
                              <span className="rounded-full bg-canvas px-2.5 py-0.5 text-xs font-bold text-muted">
                                {job.status.toUpperCase()}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <Button
                    variant="secondary"
                    disabled={snapshotPage === 1}
                    onClick={() => setSnapshotPage((current) => Math.max(1, current - 1))}
                  >
                    Previous
                  </Button>
                  <span className="text-sm text-muted">
                    Page {snapshotPage} of {snapshotTotalPages}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={snapshotPage >= snapshotTotalPages}
                    onClick={() => setSnapshotPage((current) => Math.min(snapshotTotalPages, current + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
              )}
            </div>
          </div>
      </section>

      {/* Order ledger - collapsible */}
      <section
        aria-label="Order ledger"
        className="rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
      >
        <h2>
          <button
            type="button"
            aria-expanded={salesSection === 'ledger'}
            aria-controls="order-ledger-panel"
            onClick={() => setSalesSection((current) => (current === 'ledger' ? null : 'ledger'))}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left text-base font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Order ledger
            <span
              className={`shrink-0 text-muted transition-transform ${salesSection === 'ledger' ? 'rotate-180' : ''}`}
              aria-hidden="true"
            >
              ▾
            </span>
          </button>
        </h2>
        <div id="order-ledger-panel" hidden={salesSection !== 'ledger'}>
          <div className="mt-3">
            {ledger.isError ? (
              <p role="alert" className="mt-3 text-sm font-medium text-red-700">
                The ledger could not be loaded.{' '}
                <button type="button" className="font-semibold underline" onClick={() => void ledger.refetch()}>
                  Try again
                </button>
              </p>
            ) : ledgerRows.length === 0 && !ledger.isLoading ? (
              <div className="mt-4">
                <EmptyState title="No orders match these filters" description="Try a wider date range or another shop." />
              </div>
            ) : (
              <>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
                        <th scope="col" className="py-2 pr-4 font-semibold">Date</th>
                        <th scope="col" className="py-2 pr-4 font-semibold">Reference</th>
                        <th scope="col" className="py-2 pr-4 font-semibold">Shop</th>
                        <th scope="col" className="py-2 pr-4 font-semibold">Customer</th>
                        <th scope="col" className="py-2 pr-4 font-semibold">Status</th>
                        <th scope="col" className="py-2 font-semibold">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerRows.map((row) => (
                        <tr key={row.orderId} className="border-b border-line/70 last:border-0">
                          <td className="whitespace-nowrap py-2.5 pr-4 text-muted">{formatBillingDate(row.submittedAt)}</td>
                          <td className="py-2.5 pr-4 font-medium text-ink">{row.orderReference ?? '—'}</td>
                          <td className="py-2.5 pr-4 text-muted">{row.shopName}</td>
                          <td className="py-2.5 pr-4 text-muted">
                            {row.customerName}
                            <span className="block text-xs">{row.customerWhatsapp}</span>
                          </td>
                          <td className="py-2.5 pr-4 text-muted">{row.status.replace(/_/g, ' ')}</td>
                          <td className="whitespace-nowrap py-2.5 font-medium text-ink">{formatKes(row.totalMinor)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-4 flex items-center justify-between gap-3">
                  <Button
                    variant="secondary"
                    disabled={offset === 0}
                    onClick={() => setOffset((current) => Math.max(0, current - PAGE_SIZE))}
                  >
                    Previous
                  </Button>
                  <span className="text-sm text-muted">
                    Showing {ledgerRows.length === 0 ? 0 : offset + 1}–{offset + ledgerRows.length}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={ledgerRows.length < PAGE_SIZE}
                    onClick={() => setOffset((current) => current + PAGE_SIZE)}
                  >
                    Next
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
