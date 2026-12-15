import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, Copy, Link2, MessageCircle } from 'lucide-react'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { Button } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { ErrorState } from '../../components/feedback/ErrorState'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useToast } from '../../components/feedback/toast-context'
import { orderStatusLabels } from '../../lib/copy'
import { formatKes } from '../products/money'
import {
  actionsForOrder,
  formatOrderDateTime,
  getSellerOrderErrorMessage,
  orderWhatsappMessage,
  whatsappChatUrl,
  type SellerOrderAction,
} from './sellerOrders'
import {
  useAcceptOrder,
  useApproveOrderCancellation,
  useCancelOrder,
  useIssueOrderTrackingToken,
  useOrderTrackingStatus,
  useReissueOrderTrackingToken,
  useRejectOrder,
  useRejectOrderCancellation,
  useRequestOrderCancellation,
  useRevokeOrderTrackingToken,
  useSellerOrderDetail,
  useSetOrderIssueReportStatus,
  useTransitionOrder,
} from './useSellerOrders'
import {
  ISSUE_STATUS_LABELS,
  buildTrackingUrl,
  issueCategoryLabel,
  type IssueCategory,
} from '../tracking/tracking'

type TrackingAction = 'generate' | 'reissue' | 'revoke'

function prettyKey(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^\w/, (char) => char.toUpperCase())
}

function stringifyDetailValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return JSON.stringify(value)
}

export function SellerOrderDetailPage() {
  const { shopId = '', orderId = '' } = useParams()
  const location = useLocation()
  const toast = useToast()
  const detailQuery = useSellerOrderDetail(orderId)

  const [note, setNote] = useState('')
  const [armedAction, setArmedAction] = useState<SellerOrderAction | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)

  const acceptMutation = useAcceptOrder()
  const rejectMutation = useRejectOrder()
  const transitionMutation = useTransitionOrder()
  const requestCancellationMutation = useRequestOrderCancellation()
  const approveCancellationMutation = useApproveOrderCancellation()
  const rejectCancellationMutation = useRejectOrderCancellation()
  const cancelMutation = useCancelOrder()
  const trackingStatusQuery = useOrderTrackingStatus(orderId)
  const issueTokenMutation = useIssueOrderTrackingToken()
  const reissueTokenMutation = useReissueOrderTrackingToken()
  const revokeTokenMutation = useRevokeOrderTrackingToken()
  const setIssueStatusMutation = useSetOrderIssueReportStatus()

  const [armedTrackingAction, setArmedTrackingAction] = useState<TrackingAction | null>(null)
  const [trackingError, setTrackingError] = useState<string | null>(null)
  const [issuedLink, setIssuedLink] = useState<string | null>(null)
  const [linkCopied, setLinkCopied] = useState(false)
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({})

  const isPending =
    acceptMutation.isPending ||
    rejectMutation.isPending ||
    transitionMutation.isPending ||
    requestCancellationMutation.isPending ||
    approveCancellationMutation.isPending ||
    rejectCancellationMutation.isPending ||
    cancelMutation.isPending ||
    issueTokenMutation.isPending ||
    reissueTokenMutation.isPending ||
    revokeTokenMutation.isPending ||
    setIssueStatusMutation.isPending

  async function runTrackingAction(action: TrackingAction) {
    setTrackingError(null)
    try {
      if (action === 'generate') {
        const token = await issueTokenMutation.mutateAsync(orderId)
        setIssuedLink(buildTrackingUrl(token))
        toast.success('Tracking link created. Copy it to share with the customer.')
      } else if (action === 'reissue') {
        const token = await reissueTokenMutation.mutateAsync(orderId)
        setIssuedLink(buildTrackingUrl(token))
        toast.success('New tracking link created. The previous link no longer works.')
      } else {
        await revokeTokenMutation.mutateAsync(orderId)
        setIssuedLink(null)
        toast.success('Tracking link revoked.')
      }
      setLinkCopied(false)
      setArmedTrackingAction(null)
    } catch (error) {
      setTrackingError(getSellerOrderErrorMessage(error, 'Could not update the tracking link.'))
    }
  }

  async function copyIssuedLink() {
    if (!issuedLink) return
    try {
      await navigator.clipboard.writeText(issuedLink)
      setLinkCopied(true)
    } catch {
      setLinkCopied(false)
    }
  }

  const stateReturnTo = (location.state as { ordersReturnTo?: unknown } | null)?.ordersReturnTo
  const ordersPath = `/workspace/shops/${shopId}/orders`
  const backTo =
    typeof stateReturnTo === 'string' && stateReturnTo.startsWith('/workspace/shops/')
      ? stateReturnTo
      : ordersPath

  const order = detailQuery.data ?? null

  async function runAction(action: SellerOrderAction) {
    if (!order) return
    const trimmedNote = note.trim()
    if (action.requiresReason && trimmedNote === '') {
      setDialogError('Add the reason in the note field below, then confirm again.')
      return
    }
    setDialogError(null)
    try {
      switch (action.id) {
        case 'accept':
          await acceptMutation.mutateAsync({ orderId: order.orderId })
          break
        case 'reject':
          await rejectMutation.mutateAsync({ orderId: order.orderId, reason: trimmedNote })
          break
        case 'processing':
        case 'ready_for_collection':
        case 'out_for_delivery':
        case 'completed':
          await transitionMutation.mutateAsync({
            orderId: order.orderId,
            toStatus: action.id,
            note: trimmedNote === '' ? null : trimmedNote,
          })
          break
        case 'request_cancellation':
          await requestCancellationMutation.mutateAsync({
            orderId: order.orderId,
            note: trimmedNote === '' ? null : trimmedNote,
          })
          break
        case 'approve_cancellation':
          await approveCancellationMutation.mutateAsync({
            orderId: order.orderId,
            note: trimmedNote === '' ? null : trimmedNote,
          })
          break
        case 'reject_cancellation':
          await rejectCancellationMutation.mutateAsync({
            orderId: order.orderId,
            note: trimmedNote === '' ? null : trimmedNote,
          })
          break
        case 'cancel':
          await cancelMutation.mutateAsync({ orderId: order.orderId, reason: trimmedNote })
          break
      }
      toast.success(action.successMessage)
      setArmedAction(null)
      setNote('')
    } catch (error) {
      setDialogError(getSellerOrderErrorMessage(error))
      void detailQuery.refetch()
    }
  }

  if (detailQuery.isLoading) {
    return (
      <div role="status" aria-label="Loading order" className="space-y-3">
        <div className="h-9 w-1/3 animate-tk-pulse rounded-lg bg-line" aria-hidden="true" />
        <div className="h-40 w-full animate-tk-pulse rounded-2xl bg-line" aria-hidden="true" />
        <div className="h-28 w-full animate-tk-pulse rounded-2xl bg-line" aria-hidden="true" />
      </div>
    )
  }

  if (detailQuery.isError || !order) {
    return (
      <div className="mx-auto max-w-md py-6">
        <ErrorState
          title="Could not load this order"
          message={getSellerOrderErrorMessage(
            detailQuery.error,
            'This order could not be loaded. It may belong to another shop.',
          )}
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    )
  }

  const actions = actionsForOrder(order.status, order.fulfillmentMethod)
  const whatsappUrl = whatsappChatUrl(
    order.customerWhatsapp,
    orderWhatsappMessage(order),
  )
  const deliveryEntries = order.deliveryDetails
    ? Object.entries(order.deliveryDetails).filter(([, value]) => value !== null && value !== '')
    : []
  const timestamps: Array<{ label: string; value: string | null }> = [
    { label: 'Placed', value: order.submittedAt },
    { label: 'Accepted', value: order.acceptedAt },
    { label: 'Rejected', value: order.rejectedAt },
    { label: 'Processing', value: order.processingAt },
    { label: 'Ready for collection', value: order.readyForCollectionAt },
    { label: 'Out for delivery', value: order.outForDeliveryAt },
    { label: 'Completed', value: order.completedAt },
    { label: 'Cancelled', value: order.cancelledAt },
    { label: 'Cancellation requested', value: order.cancellationRequestedAt },
  ]

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/workspace' },
          { label: 'Shops', href: '/workspace/shops' },
          { label: order.shopName, href: `/workspace/shops/${shopId}` },
          { label: 'Orders', href: ordersPath },
          { label: order.orderReference },
        ]}
      />

      <Link
        to={backTo}
        className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-dark hover:underline"
      >
        <ArrowLeft size={18} strokeWidth={1.8} aria-hidden="true" />
        Back to orders
      </Link>

      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{order.orderReference}</h1>
        <StatusBadge kind="order" status={order.status} />
      </div>
      <p className="mt-1 text-sm text-muted">
        Placed {formatOrderDateTime(order.submittedAt)} ·{' '}
        {order.fulfillmentMethod === 'delivery' ? 'Delivery' : 'Collection'} from {order.shopName}
      </p>

      {order.status === 'cancellation_requested' ? (
        <p
          role="alert"
          className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-medium text-red-800"
        >
          The customer has asked to cancel this order (it was{' '}
          {order.cancellationReturnStatus
            ? orderStatusLabels[order.cancellationReturnStatus].toLowerCase()
            : 'in progress'}
          ). Approve the cancellation to cancel the order and restore any deducted stock, or reject
          the request to continue.
        </p>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          <section aria-label="Ordered items" className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold">Items</h2>
            <ul className="mt-3 divide-y divide-line">
              {order.items.map((item) => {
                const attributeText = item.variantAttributes
                  ? Object.values(item.variantAttributes)
                      .map((value) => stringifyDetailValue(value))
                      .filter((value) => value !== '—')
                      .join(' · ')
                  : ''
                return (
                  <li key={item.orderItemId} className="flex items-start justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <p className="font-medium">{item.productTitle}</p>
                      {item.variantName || attributeText ? (
                        <p className="mt-0.5 text-sm text-muted">
                          {[item.variantName, attributeText].filter(Boolean).join(' · ')}
                        </p>
                      ) : null}
                      <p className="mt-0.5 text-sm text-muted">
                        {item.quantity} × {formatKes(item.unitPriceMinor)}
                      </p>
                    </div>
                    <p className="shrink-0 font-semibold">{formatKes(item.lineTotalMinor)}</p>
                  </li>
                )
              })}
            </ul>
            <dl className="mt-4 space-y-1.5 border-t border-line pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd className="font-medium">{formatKes(order.subtotalMinor)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Delivery fee</dt>
                <dd className="font-medium">
                  {order.fulfillmentMethod === 'collection'
                    ? 'Not applicable'
                    : order.deliveryFeeMinor > 0
                      ? formatKes(order.deliveryFeeMinor)
                      : 'To be confirmed by seller'}
                </dd>
              </div>
              <div className="flex justify-between text-base">
                <dt className="font-semibold">Total</dt>
                <dd className="font-semibold">{formatKes(order.totalMinor)}</dd>
              </div>
            </dl>
          </section>

          <section aria-label="Fulfilment" className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold">
              {order.fulfillmentMethod === 'delivery' ? 'Delivery details' : 'Collection'}
            </h2>
            {order.fulfillmentMethod === 'delivery' ? (
              deliveryEntries.length > 0 ? (
                <dl className="mt-3 space-y-2 text-sm">
                  {deliveryEntries.map(([key, value]) => (
                    <div key={key} className="flex flex-wrap justify-between gap-2">
                      <dt className="text-muted">{prettyKey(key)}</dt>
                      <dd className="font-medium">{stringifyDetailValue(value)}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-2 text-sm text-muted">No delivery details were provided.</p>
              )
            ) : (
              <p className="mt-2 text-sm text-muted">
                The customer will collect this order from {order.shopName}.
              </p>
            )}
          </section>

          <section aria-label="Status history" className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold">Status history</h2>
            <ol className="mt-3 space-y-4">
              {order.history.map((entry, index) => (
                <li key={`${entry.createdAt}-${index}`} className="border-l-2 border-line pl-4">
                  <p className="text-sm font-semibold">
                    {orderStatusLabels[entry.newStatus]}
                    {entry.previousStatus
                      ? ` (from ${orderStatusLabels[entry.previousStatus].toLowerCase()})`
                      : ''}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatOrderDateTime(entry.createdAt)} ·{' '}
                    {entry.actorKind === 'seller'
                      ? 'Seller'
                      : entry.actorKind === 'customer'
                        ? 'Customer'
                        : 'System'}
                  </p>
                  {entry.note ? (
                    <p className="mt-1 text-sm italic text-muted">“{entry.note}”</p>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>

          <section aria-label="Customer issue reports" className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold">Customer issue reports</h2>
            {order.issueReports.length === 0 ? (
              <p className="mt-2 text-sm text-muted">
                No issue reports yet. Reports submitted by the customer from their tracking link
                will appear here.
              </p>
            ) : (
              <ul className="mt-3 space-y-4">
                {order.issueReports.map((report) => (
                  <li key={report.id} className="rounded-xl bg-canvas px-4 py-3">
                    <p className="text-sm font-semibold">
                      {issueCategoryLabel(report.category as IssueCategory)}{' '}
                      <span className="font-normal text-muted">
                        · {ISSUE_STATUS_LABELS[report.status]} · {formatOrderDateTime(report.createdAt)}
                      </span>
                    </p>
                    <p className="mt-1 text-sm text-muted">{report.description}</p>
                    {report.resolutionNote ? (
                      <p className="mt-1 text-sm italic text-muted">Seller note: “{report.resolutionNote}”</p>
                    ) : null}
                    {report.status !== 'resolved' ? (
                      <div className="mt-3">
                        <label className="block text-sm font-medium">
                          Seller note (optional, shown to the customer)
                          <input
                            aria-label={`Seller note for ${issueCategoryLabel(report.category as IssueCategory)} report`}
                            type="text"
                            value={reportNotes[report.id] ?? ''}
                            onChange={(event) =>
                              setReportNotes((current) => ({ ...current, [report.id]: event.target.value }))
                            }
                            maxLength={500}
                            placeholder="e.g. We will replace the damaged item today"
                            className="mt-1 min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
                          />
                        </label>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            disabled={setIssueStatusMutation.isPending}
                            onClick={() =>
                              setIssueStatusMutation.mutate(
                                {
                                  reportId: report.id,
                                  status: 'reviewed',
                                  resolutionNote: (reportNotes[report.id] ?? '').trim() || null,
                                  orderId: order.orderId,
                                },
                                { onError: () => toast.error('Could not update this report.') },
                              )
                            }
                          >
                            Mark reviewed
                          </Button>
                          <Button
                            disabled={setIssueStatusMutation.isPending}
                            onClick={() =>
                              setIssueStatusMutation.mutate(
                                {
                                  reportId: report.id,
                                  status: 'resolved',
                                  resolutionNote: (reportNotes[report.id] ?? '').trim() || null,
                                  orderId: order.orderId,
                                },
                                { onError: () => toast.error('Could not update this report.') },
                              )
                            }
                          >
                            Mark resolved
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs leading-5 text-muted">
              Reports are allegations from the customer, not confirmed findings. They do not
              change the order status.
            </p>
          </section>
        </div>

        <div className="space-y-5">
          <section aria-label="Customer" className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold">Customer</h2>
            <p className="mt-2 font-medium">{order.customerName}</p>
            <p className="mt-0.5 text-sm text-muted">{order.customerWhatsapp}</p>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <MessageCircle size={18} strokeWidth={1.8} aria-hidden="true" />
              Message on WhatsApp
            </a>
            <p className="mt-2 text-xs leading-5 text-muted">
              Opens WhatsApp with a prefilled message. You review and send it yourself.
            </p>
          </section>

          <section aria-label="Tracking link" className="rounded-2xl border border-line bg-white p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Link2 size={18} strokeWidth={1.8} aria-hidden="true" />
              Tracking link
            </h2>
            {trackingStatusQuery.isLoading ? (
              <p className="mt-2 text-sm text-muted" role="status">Checking tracking link…</p>
            ) : trackingStatusQuery.data?.isActive ? (
              <p className="mt-2 text-sm text-muted">
                An active link exists
                {trackingStatusQuery.data.activeCreatedAt
                  ? ` (created ${formatOrderDateTime(trackingStatusQuery.data.activeCreatedAt)})`
                  : ''}
                . Reissuing replaces it — the previous link stops working immediately.
              </p>
            ) : (
              <p className="mt-2 text-sm text-muted">
                No active tracking link for this order.
                {trackingStatusQuery.data?.lastRevokedAt
                  ? ` Last link revoked ${formatOrderDateTime(trackingStatusQuery.data.lastRevokedAt)}.`
                  : ''}
              </p>
            )}
            {trackingStatusQuery.isError ? (
              <p role="alert" className="mt-2 text-sm font-medium text-red-800">
                {getSellerOrderErrorMessage(trackingStatusQuery.error, 'Could not check the tracking link.')}
              </p>
            ) : null}

            {issuedLink ? (
              <div className="mt-3 rounded-xl bg-canvas px-3 py-2">
                <p className="break-all text-xs">{issuedLink}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => void copyIssuedLink()}>
                    <Copy size={16} strokeWidth={1.8} aria-hidden="true" />
                    {linkCopied ? 'Copied' : 'Copy link'}
                  </Button>
                </div>
                <p className="mt-2 text-xs leading-5 text-muted">
                  Shown once — copy and share it with the customer yourself (for example on
                  WhatsApp). It cannot be retrieved again; reissue if needed.
                </p>
              </div>
            ) : null}

            <div className="mt-3 flex flex-col gap-2">
              {trackingStatusQuery.data?.isActive ? (
                <>
                  <Button
                    variant="secondary"
                    disabled={isPending}
                    onClick={() => {
                      setTrackingError(null)
                      setArmedTrackingAction('reissue')
                    }}
                  >
                    Reissue tracking link
                  </Button>
                  <Button
                    variant="danger"
                    disabled={isPending}
                    onClick={() => {
                      setTrackingError(null)
                      setArmedTrackingAction('revoke')
                    }}
                  >
                    Revoke tracking link
                  </Button>
                </>
              ) : (
                <Button
                  disabled={isPending || trackingStatusQuery.isLoading}
                  onClick={() => {
                    setTrackingError(null)
                    setArmedTrackingAction('generate')
                  }}
                >
                  Generate tracking link
                </Button>
              )}
            </div>
            {trackingError ? (
              <p role="alert" className="mt-2 text-sm font-medium text-red-800">
                {trackingError}
              </p>
            ) : null}
          </section>

          {actions.length > 0 ? (
            <section aria-label="Order actions" className="rounded-2xl border border-line bg-white p-5">
              <h2 className="text-base font-semibold">Actions</h2>
              <label className="mt-3 block text-sm font-medium">
                Note {actions.some((action) => action.requiresReason) ? '(reason required for reject/cancel)' : '(optional)'}
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder="Add a note or the reason for your next action"
                  className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-brand"
                />
              </label>
              <div className="mt-3 flex flex-col gap-2">
                {actions.map((action) => (
                  <Button
                    key={action.id}
                    variant={action.variant}
                    disabled={isPending}
                    onClick={() => {
                      setDialogError(null)
                      setArmedAction(action)
                    }}
                  >
                    {action.label}
                  </Button>
                ))}
              </div>
            </section>
          ) : null}

          <section aria-label="Order timestamps" className="rounded-2xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold">Timeline</h2>
            <dl className="mt-3 space-y-2 text-sm">
              {timestamps
                .filter((entry) => entry.value !== null)
                .map((entry) => (
                  <div key={entry.label} className="flex flex-wrap justify-between gap-2">
                    <dt className="text-muted">{entry.label}</dt>
                    <dd className="font-medium">{formatOrderDateTime(entry.value as string)}</dd>
                  </div>
                ))}
            </dl>
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={armedAction !== null}
        title={armedAction?.confirmTitle ?? ''}
        description={
          armedAction
            ? armedAction.requiresReason
              ? `${armedAction.confirmDescription} The reason from the note field will be recorded.`
              : armedAction.confirmDescription
            : undefined
        }
        confirmLabel={armedAction?.label ?? 'Confirm'}
        variant={armedAction?.variant === 'danger' ? 'danger' : 'primary'}
        isPending={isPending}
        error={dialogError}
        onConfirm={() => {
          if (armedAction) void runAction(armedAction)
        }}
        onCancel={() => {
          if (!isPending) {
            setArmedAction(null)
            setDialogError(null)
          }
        }}
      />

      <ConfirmDialog
        open={armedTrackingAction !== null}
        title={
          armedTrackingAction === 'generate'
            ? 'Generate a tracking link?'
            : armedTrackingAction === 'reissue'
              ? 'Reissue the tracking link?'
              : 'Revoke the tracking link?'
        }
        description={
          armedTrackingAction === 'generate'
            ? 'Create a private link the customer can use to track this order. You will be shown the link once to copy and share.'
            : armedTrackingAction === 'reissue'
              ? 'The current link will stop working immediately and a new link will be shown once. Share the new link with the customer yourself.'
              : 'The customer will no longer be able to track this order with the current link. You can generate a new one later.'
        }
        confirmLabel={
          armedTrackingAction === 'generate'
            ? 'Generate link'
            : armedTrackingAction === 'reissue'
              ? 'Reissue link'
              : 'Revoke link'
        }
        variant={armedTrackingAction === 'revoke' ? 'danger' : 'primary'}
        isPending={isPending}
        error={trackingError}
        onConfirm={() => {
          if (armedTrackingAction) void runTrackingAction(armedTrackingAction)
        }}
        onCancel={() => {
          if (!isPending) {
            setArmedTrackingAction(null)
            setTrackingError(null)
          }
        }}
      />
    </div>
  )
}
