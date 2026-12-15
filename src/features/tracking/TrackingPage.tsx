import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CheckCircle2, Frown, Loader2, PackageCheck, XCircle } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { ErrorState } from '../../components/feedback/ErrorState'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useToast } from '../../components/feedback/toast-context'
import { orderStatusLabels } from '../../lib/copy'
import { formatKes } from '../products/money'
import { publicShopPath } from '../shops/publicShopUrl'
import { formatOrderDateTime } from '../orders/sellerOrders'
import {
  ISSUE_CATEGORIES,
  ISSUE_STATUS_LABELS,
  getTrackingErrorMessage,
  issueCategoryLabel,
  type IssueCategory,
} from './tracking'
import {
  useConfirmTrackingReceipt,
  useRequestTrackingCancellation,
  useSubmitTrackingIssue,
  useTrackingOrder,
} from './useTracking'

const TOKEN_PATTERN = /^[0-9a-f]{64}$/

function actorLabel(kind: string): string {
  if (kind === 'seller') return 'Seller'
  if (kind === 'customer') return 'You'
  return 'Tokologue'
}

function prettyKey(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^\w/, (char) => char.toUpperCase())
}

function stringifyValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return JSON.stringify(value)
}

export function TrackingPage() {
  const { token = '' } = useParams()
  const toast = useToast()
  const tokenValidFormat = TOKEN_PATTERN.test(token)
  const trackingQuery = useTrackingOrder(tokenValidFormat ? token : '')

  const confirmReceiptMutation = useConfirmTrackingReceipt()
  const cancellationMutation = useRequestTrackingCancellation()
  const issueMutation = useSubmitTrackingIssue()

  const [confirmReceiptOpen, setConfirmReceiptOpen] = useState(false)
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)

  const [issueCategory, setIssueCategory] = useState<IssueCategory>('not_received')
  const [issueDescription, setIssueDescription] = useState('')
  const [issueError, setIssueError] = useState<string | null>(null)
  const submissionKeyRef = useRef<string>(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `issue-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )

  const order = trackingQuery.data ?? null
  const actionsPending =
    confirmReceiptMutation.isPending || cancellationMutation.isPending || issueMutation.isPending

  async function handleConfirmReceipt() {
    setActionError(null)
    try {
      await confirmReceiptMutation.mutateAsync({ token })
      setConfirmReceiptOpen(false)
      toast.success('Receipt confirmed. Thank you!')
    } catch (error) {
      setActionError(getTrackingErrorMessage(error))
    }
  }

  async function handleRequestCancellation() {
    setActionError(null)
    try {
      await cancellationMutation.mutateAsync({ token, reason: cancelReason })
      setCancelDialogOpen(false)
      setCancelReason('')
      toast.success('Cancellation requested. The seller will review it.')
    } catch (error) {
      setActionError(getTrackingErrorMessage(error))
    }
  }

  async function handleSubmitIssue(event: React.FormEvent) {
    event.preventDefault()
    setIssueError(null)
    const description = issueDescription.trim()
    if (description === '') {
      setIssueError('Please describe the issue.')
      return
    }
    try {
      const result = await issueMutation.mutateAsync({
        token,
        category: issueCategory,
        description,
        submissionKey: submissionKeyRef.current,
      })
      if (result.duplicate) {
        toast.success('This report was already received.')
      } else {
        toast.success('Issue report received. The seller can see it on this order.')
      }
      setIssueDescription('')
      submissionKeyRef.current =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `issue-${Date.now()}-${Math.random().toString(36).slice(2)}`
    } catch (error) {
      setIssueError(getTrackingErrorMessage(error))
    }
  }

  if (!tokenValidFormat) {
    return (
      <div className="mx-auto max-w-md py-10">
        <ErrorState
          title="This tracking link isn't valid"
          message="Please check the link you were given for this order."
        />
      </div>
    )
  }

  if (trackingQuery.isLoading) {
    return (
      <div role="status" aria-label="Loading your order" className="mx-auto max-w-3xl space-y-3">
        <div className="h-9 w-1/3 animate-tk-pulse rounded-lg bg-line" aria-hidden="true" />
        <div className="h-40 w-full animate-tk-pulse rounded-2xl bg-line" aria-hidden="true" />
        <div className="h-28 w-full animate-tk-pulse rounded-2xl bg-line" aria-hidden="true" />
      </div>
    )
  }

  if (trackingQuery.isError) {
    const message = getTrackingErrorMessage(trackingQuery.error)
    const isInvalid = /isn't valid/i.test(message)
    return (
      <div className="mx-auto max-w-md py-10">
        {isInvalid ? (
          <ErrorState title="This tracking link isn't valid" message={message} />
        ) : (
          <ErrorState
            title="Could not load your order"
            message={message}
            onRetry={() => void trackingQuery.refetch()}
          />
        )}
      </div>
    )
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-md py-10">
        <ErrorState
          title="This tracking link isn't valid"
          message="The link may have been replaced or revoked by the seller. Please ask the seller for a new tracking link."
        />
      </div>
    )
  }

  const deliveryEntries = order.deliveryDetails
    ? Object.entries(order.deliveryDetails).filter(([, value]) => value !== null && value !== '')
    : []

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-dark">Your order</p>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <h1 className="break-words text-2xl font-semibold tracking-tight text-ink">
          {order.orderReference}
        </h1>
        <StatusBadge kind="order" status={order.status} />
      </div>
      <p className="mt-1 text-sm text-muted">
        Placed {formatOrderDateTime(order.submittedAt)}
        {order.shopName ? (
          <>
            {' · From '}
            {order.shopSlug ? (
              <Link to={publicShopPath(order.shopSlug)} className="font-semibold text-brand-dark hover:underline">
                {order.shopName}
              </Link>
            ) : (
              order.shopName
            )}
          </>
        ) : null}
      </p>

      {order.cancellationPending ? (
        <p
          role="alert"
          className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm font-medium text-amber-900"
        >
          You asked to cancel this order. The seller will review the request — the order is paused
          until they decide. Requested {formatOrderDateTime(order.cancellationRequestedAt ?? order.submittedAt)}.
        </p>
      ) : null}

      {actionError ? (
        <p role="alert" className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-medium text-red-800">
          {actionError}
        </p>
      ) : null}

      <div className="mt-6 space-y-5">
        <section aria-label="Ordered items" className="rounded-2xl border border-line bg-white p-5 md:p-6">
          <h2 className="text-base font-semibold">Items</h2>
          <ul className="mt-3 divide-y divide-line">
            {order.items.map((item, index) => (
              <li key={`${item.productTitle}-${index}`} className="flex items-start justify-between gap-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-ink">{item.productTitle}</p>
                  {item.variantName ? <p className="text-muted">{item.variantName}</p> : null}
                  <p className="text-muted">Qty {item.quantity} × {formatKes(item.unitPriceMinor)}</p>
                </div>
                <p className="shrink-0 font-semibold text-ink">{formatKes(item.lineTotalMinor)}</p>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1.5 border-t border-line pt-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted">Subtotal</dt>
              <dd className="text-ink">{formatKes(order.subtotalMinor)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">Delivery fee</dt>
              <dd className="text-ink">
                {order.fulfillmentMethod === 'collection'
                  ? 'Not applicable'
                  : order.deliveryFeeMinor > 0
                    ? formatKes(order.deliveryFeeMinor)
                    : 'To be confirmed by seller'}
              </dd>
            </div>
            <div className="flex justify-between text-base">
              <dt className="font-semibold text-ink">Total (items)</dt>
              <dd className="font-semibold text-ink">{formatKes(order.totalMinor)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs leading-5 text-muted">
            For {order.customerName} · {order.fulfillmentMethod === 'delivery' ? 'Delivery' : 'Collection'}
            {order.fulfillmentMethod === 'delivery' && deliveryEntries.length > 0
              ? ` — ${deliveryEntries.map(([key, value]) => `${prettyKey(key)}: ${stringifyValue(value)}`).join(' · ')}`
              : ''}
          </p>
        </section>

        <section aria-label="Order status" className="rounded-2xl border border-line bg-white p-5 md:p-6">
          <h2 className="text-base font-semibold">Status</h2>
          <ol className="mt-3 space-y-4">
            {order.history.map((entry, index) => (
              <li key={`${entry.createdAt}-${index}`} className="border-l-2 border-line pl-4">
                <p className="text-sm font-semibold text-ink">
                  {orderStatusLabels[entry.newStatus]}
                  {entry.previousStatus
                    ? ` (from ${orderStatusLabels[entry.previousStatus].toLowerCase()})`
                    : ''}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {formatOrderDateTime(entry.createdAt)} · {actorLabel(entry.actorKind)}
                </p>
                {entry.note ? <p className="mt-1 text-sm italic text-muted">“{entry.note}”</p> : null}
              </li>
            ))}
          </ol>
        </section>

        {(order.canConfirmReceipt || order.canRequestCancellation) && (
          <section aria-label="Order actions" className="rounded-2xl border border-line bg-white p-5 md:p-6">
            <h2 className="text-base font-semibold">What would you like to do?</h2>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              {order.canConfirmReceipt ? (
                <Button
                  disabled={actionsPending}
                  onClick={() => {
                    setActionError(null)
                    setConfirmReceiptOpen(true)
                  }}
                >
                  <PackageCheck size={18} strokeWidth={1.8} aria-hidden="true" />
                  Confirm receipt
                </Button>
              ) : null}
              {order.canRequestCancellation ? (
                <Button
                  variant="secondary"
                  disabled={actionsPending}
                  onClick={() => {
                    setActionError(null)
                    setCancelDialogOpen(true)
                  }}
                >
                  <XCircle size={18} strokeWidth={1.8} aria-hidden="true" />
                  Request cancellation
                </Button>
              ) : null}
            </div>
            {order.canConfirmReceipt ? (
              <p className="mt-2 text-xs leading-5 text-muted">
                Confirm when you have received your items. This marks the order completed.
              </p>
            ) : null}
          </section>
        )}

        {order.status === 'completed' ? (
          <p className="flex items-start gap-2 rounded-2xl border border-green-200 bg-green-50 px-5 py-4 text-sm font-medium text-green-900">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            This order is completed. Thank you for shopping with us.
          </p>
        ) : null}

        <section aria-label="Report an issue" className="rounded-2xl border border-line bg-white p-5 md:p-6">
          <h2 className="text-base font-semibold">Report an issue with this order</h2>
          <form onSubmit={handleSubmitIssue} className="mt-3 space-y-3">
            <label className="block text-sm font-medium text-ink">
              Issue type
              <select
                value={issueCategory}
                onChange={(event) => setIssueCategory(event.target.value as IssueCategory)}
                className="mt-1 w-full min-h-11 rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
              >
                {ISSUE_CATEGORIES.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-ink">
              Describe the issue
              <textarea
                value={issueDescription}
                onChange={(event) => setIssueDescription(event.target.value)}
                rows={4}
                maxLength={1000}
                placeholder="Tell the seller what went wrong with this order"
                className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
              />
              <span className="mt-1 block text-right text-xs text-muted">
                {issueDescription.length}/1000
              </span>
            </label>
            {issueError ? (
              <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
                {issueError}
              </p>
            ) : null}
            <Button type="submit" disabled={issueMutation.isPending}>
              {issueMutation.isPending ? (
                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
              ) : (
                <Frown size={18} strokeWidth={1.8} aria-hidden="true" />
              )}
              Send report to seller
            </Button>
            <p className="text-xs leading-5 text-muted">
              You can report a problem at any stage of your order. Sending a report does not
              confirm receipt and does not change your order status — the seller will see it on
              your order and can respond here. Use “Confirm receipt” only once your items have
              actually arrived and been handed to you.
            </p>
          </form>

          {order.issueReports.length > 0 ? (
            <div className="mt-5 border-t border-line pt-4">
              <h3 className="text-sm font-semibold text-ink">Your reports</h3>
              <ul className="mt-2 space-y-3">
                {order.issueReports.map((report, index) => (
                  <li key={`${report.createdAt}-${index}`} className="rounded-xl bg-canvas px-4 py-3 text-sm">
                    <p className="font-medium text-ink">
                      {issueCategoryLabel(report.category)}{' '}
                      <span className="font-normal text-muted">
                        · {ISSUE_STATUS_LABELS[report.status]} · {formatOrderDateTime(report.createdAt)}
                      </span>
                    </p>
                    <p className="mt-1 text-muted">{report.description}</p>
                    {report.resolutionNote ? (
                      <p className="mt-1 italic text-muted">Seller: “{report.resolutionNote}”</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </div>

      <ConfirmDialog
        open={confirmReceiptOpen}
        title="Confirm you received this order?"
        description="This will mark your order as completed. Please only confirm once you have your items."
        confirmLabel="Confirm receipt"
        isPending={confirmReceiptMutation.isPending}
        onConfirm={() => void handleConfirmReceipt()}
        onCancel={() => {
          if (!confirmReceiptMutation.isPending) setConfirmReceiptOpen(false)
        }}
      />

      <ConfirmDialog
        open={cancelDialogOpen}
        title="Request cancellation?"
        description="The seller will review your request and decide. Your order will not be cancelled automatically, and you can add an optional reason below."
        confirmLabel="Send cancellation request"
        variant="danger"
        isPending={cancellationMutation.isPending}
        onConfirm={() => void handleRequestCancellation()}
        onCancel={() => {
          if (!cancellationMutation.isPending) setCancelDialogOpen(false)
        }}
      >
        <label className="mt-3 block text-sm font-medium text-ink">
          Reason (optional)
          <textarea
            value={cancelReason}
            onChange={(event) => setCancelReason(event.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Why would you like to cancel?"
            className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
          />
          <span className="mt-1 block text-right text-xs text-muted">{cancelReason.length}/500</span>
        </label>
      </ConfirmDialog>
    </div>
  )
}
