export type OrderStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'processing'
  | 'ready_for_collection'
  | 'out_for_delivery'
  | 'completed'
  | 'cancelled'
  | 'cancellation_requested'

export const ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'accepted',
  'processing',
  'ready_for_collection',
  'out_for_delivery',
  'completed',
  'cancellation_requested',
  'rejected',
  'cancelled',
]

export type FulfillmentMethod = 'delivery' | 'collection'

export interface SellerOrderListItem {
  orderId: string
  orderReference: string
  shopId: string
  shopName: string
  customerName: string
  customerWhatsapp: string
  fulfillmentMethod: FulfillmentMethod
  status: OrderStatus
  subtotalMinor: number
  deliveryFeeMinor: number
  totalMinor: number
  itemCount: number
  submittedAt: string
  totalCount: number
}

export interface SellerOrderItemSnapshot {
  orderItemId: string
  productId: string
  variantId: string | null
  productTitle: string
  variantName: string | null
  variantAttributes: Record<string, unknown> | null
  quantity: number
  unitPriceMinor: number
  currency: string
  lineTotalMinor: number
}

export interface SellerOrderHistoryEntry {
  previousStatus: OrderStatus | null
  newStatus: OrderStatus
  actorKind: 'seller' | 'system' | 'customer'
  note: string | null
  createdAt: string
}

export interface OrderIssueReport {
  id: string
  category: string
  description: string
  status: 'open' | 'reviewed' | 'resolved'
  resolutionNote: string | null
  handledAt: string | null
  createdAt: string
  updatedAt: string
}

export interface OrderTrackingSummary {
  isActive: boolean
  activeCreatedAt: string | null
  lastRevokedAt: string | null
  tokensIssued: number
}

export interface SellerOrderDetail {
  orderId: string
  orderReference: string
  shopId: string
  shopName: string
  shopSlug: string
  customerName: string
  customerWhatsapp: string
  fulfillmentMethod: FulfillmentMethod
  deliveryDetails: Record<string, unknown> | null
  subtotalMinor: number
  deliveryFeeMinor: number
  totalMinor: number
  status: OrderStatus
  submittedAt: string
  acceptedAt: string | null
  rejectedAt: string | null
  processingAt: string | null
  readyForCollectionAt: string | null
  outForDeliveryAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  cancellationRequestedAt: string | null
  cancellationReturnStatus: OrderStatus | null
  updatedAt: string
  items: SellerOrderItemSnapshot[]
  history: SellerOrderHistoryEntry[]
  issueReports: OrderIssueReport[]
  tracking: OrderTrackingSummary
}

export type SellerOrderActionId =
  | 'accept'
  | 'reject'
  | 'processing'
  | 'ready_for_collection'
  | 'out_for_delivery'
  | 'completed'
  | 'request_cancellation'
  | 'approve_cancellation'
  | 'reject_cancellation'
  | 'cancel'

export interface SellerOrderAction {
  id: SellerOrderActionId
  label: string
  variant: 'primary' | 'secondary' | 'danger'
  requiresReason: boolean
  confirmTitle: string
  confirmDescription: string
  successMessage: string
}

/**
 * Actions valid for the current status + fulfillment method. Mirrors the
 * backend transition matrix in public.transition_order_status and friends;
 * the database remains the authority and rejects anything else.
 */
export function actionsForOrder(
  status: OrderStatus,
  fulfillmentMethod: FulfillmentMethod,
): SellerOrderAction[] {
  const cancellationRequest: SellerOrderAction = {
    id: 'request_cancellation',
    label: 'Record customer cancellation request',
    variant: 'secondary',
    requiresReason: false,
    confirmTitle: 'Record a customer cancellation request?',
    confirmDescription:
      'Record that the customer asked to cancel (for example by WhatsApp). This does not cancel the order yet: it pauses the order until you approve or reject the request.',
    successMessage: 'Customer cancellation request recorded.',
  }
  const cancel: SellerOrderAction = {
    id: 'cancel',
    label: 'Cancel on behalf of customer',
    variant: 'danger',
    requiresReason: true,
    confirmTitle: 'Cancel on behalf of customer?',
    confirmDescription:
      'Cancel this order at the customer\u2019s request (for example, they contacted you by WhatsApp or phone). A reason is required. Any stock deducted at acceptance will be restored immediately. This cannot be undone.',
    successMessage: 'Order cancelled on behalf of the customer.',
  }
  const complete: SellerOrderAction = {
    id: 'completed',
    label: 'Mark completed',
    variant: 'secondary',
    requiresReason: false,
    confirmTitle: 'Mark this order completed?',
    confirmDescription: 'Complete the order when you are satisfied the customer has received the goods.',
    successMessage: 'Order marked completed.',
  }

  switch (status) {
    case 'pending':
      return [
        {
          id: 'accept',
          label: 'Accept order',
          variant: 'primary',
          requiresReason: false,
          confirmTitle: 'Accept this order?',
          confirmDescription:
            'Tracked stock for every item will be deducted now. If any item no longer has enough stock, the whole acceptance will be refused and nothing will be deducted.',
          successMessage: 'Order accepted. Tracked stock deducted.',
        },
        {
          id: 'reject',
          label: 'Reject order',
          variant: 'danger',
          requiresReason: true,
          confirmTitle: 'Reject this order?',
          confirmDescription:
            'The order will be rejected and the customer can be told why via WhatsApp. No stock is deducted or restored.',
          successMessage: 'Order rejected.',
        },
        cancellationRequest,
        cancel,
      ]
    case 'accepted':
      return [
        {
          id: 'processing',
          label: 'Start processing',
          variant: 'primary',
          requiresReason: false,
          confirmTitle: 'Start processing this order?',
          confirmDescription: 'Move the order to Processing.',
          successMessage: 'Order is now processing.',
        },
        cancellationRequest,
        cancel,
      ]
    case 'processing':
      return [
        fulfillmentMethod === 'collection'
          ? {
              id: 'ready_for_collection' as const,
              label: 'Ready for collection',
              variant: 'primary' as const,
              requiresReason: false,
              confirmTitle: 'Mark ready for collection?',
              confirmDescription: 'The customer can be told the order is ready to collect.',
              successMessage: 'Order marked ready for collection.',
            }
          : {
              id: 'out_for_delivery' as const,
              label: 'Out for delivery',
              variant: 'primary' as const,
              requiresReason: false,
              confirmTitle: 'Mark out for delivery?',
              confirmDescription: 'Mark the order as handed to the delivery provider.',
              successMessage: 'Order marked out for delivery.',
            },
        complete,
        cancellationRequest,
        cancel,
      ]
    case 'ready_for_collection':
    case 'out_for_delivery':
      return [
        { ...complete, variant: 'primary' },
        cancel,
      ]
    case 'cancellation_requested':
      return [
        {
          id: 'approve_cancellation',
          label: 'Approve cancellation request',
          variant: 'primary',
          requiresReason: false,
          confirmTitle: 'Approve this cancellation request?',
          confirmDescription:
            'This resolves the customer\u2019s request by cancelling the order. Any stock deducted at acceptance will be restored immediately.',
          successMessage: 'Cancellation approved and deducted stock restored.',
        },
        {
          id: 'reject_cancellation',
          label: 'Reject cancellation request',
          variant: 'secondary',
          requiresReason: false,
          confirmTitle: 'Reject this cancellation request?',
          confirmDescription:
            'The order returns to its status from before the request and fulfilment can continue. No stock is restored.',
          successMessage: 'Cancellation request rejected. The order continues.',
        },
      ]
    default:
      return []
  }
}

export function whatsappChatUrl(whatsappNumber: string, message: string): string {
  const digits = whatsappNumber.replace(/\D/g, '')
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}

export function orderWhatsappMessage(order: {
  orderReference: string
  customerName: string
  shopName: string
  status: OrderStatus
}): string {
  const firstName = order.customerName.trim().split(/\s+/)[0] ?? 'there'
  return (
    `Hello ${firstName}, this is ${order.shopName} about your Tokologue order ${order.orderReference}. ` +
    `Your order status is currently being updated. Please reply here if you need anything.`
  )
}

export function formatOrderDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

export function formatOrderDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message: unknown }).message
    if (typeof message === 'string') return message
  }
  return ''
}

/** Map order RPC errors to seller-facing copy. Backend messages are
 * written for sellers; only transport/auth noise is masked. */
export function getSellerOrderErrorMessage(
  error: unknown,
  fallback = 'Could not update this order. Please try again.',
): string {
  const message = errorMessage(error)
  if (!message) return fallback
  if (/permission denied/i.test(message) || /42501/.test(message)) {
    return 'You do not have permission to manage orders for this shop.'
  }
  if (/authentication is required/i.test(message)) {
    return 'Your session has expired. Please sign in again.'
  }
  if (/was not found/i.test(message)) {
    return 'This order was not found. It may belong to another shop.'
  }
  if (/fetch|network|failed to fetch/i.test(message)) return fallback
  return message
}
