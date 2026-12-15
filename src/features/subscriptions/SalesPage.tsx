import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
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
import { useBillingShops } from './useSubscriptions'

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

      <section aria-label="Sales filters" className="mb-6 grid gap-3 rounded-2xl border border-line bg-white p-5 shadow-soft sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-medium text-ink">
          Shop
          <select
            aria-label="Shop"
            value={shopId}
            onChange={(event) => resetOffset(setShopId)(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink"
          >
            <option value="">All shops</option>
            {(shops.data ?? []).map((shop) => (
              <option key={shop.shopId} value={shop.shopId}>
                {shop.shopName}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-ink">
          Status
          <select
            aria-label="Order status"
            value={status}
            onChange={(event) => resetOffset(setStatus)(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink"
          >
            {STATUS_OPTIONS.map((value) => (
              <option key={value || 'all'} value={value}>
                {value === '' ? 'All statuses' : value.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-ink">
          From
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(event) => resetOffset(setFromDate)(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink"
          />
        </label>
        <label className="text-sm font-medium text-ink">
          To
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(event) => resetOffset(setToDate)(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink"
          />
        </label>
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

      <section aria-label="Sales by shop" className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6">
        <h2 className="text-base font-semibold text-ink">Sales by shop</h2>
        {summaryRows.length === 0 && !summary.isLoading ? (
          <p className="mt-2 text-sm text-muted">No sales in this period yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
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
      </section>

      <section aria-label="Order ledger" className="rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">Order ledger</h2>
          <Link to="/workspace/billing" className="text-sm font-semibold text-brand-dark hover:underline">
            Sales snapshots are in Billing
          </Link>
        </div>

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
      </section>
    </div>
  )
}
