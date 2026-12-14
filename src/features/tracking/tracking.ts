import { normalizeBasePath } from '../shops/publicShopUrl'
import type { FulfillmentMethod, OrderStatus } from '../orders/sellerOrders'

export interface TrackingItem {
  productTitle: string
  variantName: string | null
  quantity: number
  unitPriceMinor: number
  currency: string
  lineTotalMinor: number
}

export interface TrackingHistoryEntry {
  previousStatus: OrderStatus | null
  newStatus: OrderStatus
  actorKind: 'seller' | 'system' | 'customer'
  note: string | null
  createdAt: string
}

export type IssueCategory =
  | 'not_received'
  | 'incorrect_items'
  | 'missing_items'
  | 'damaged'
  | 'other'

export const ISSUE_CATEGORIES: Array<{ id: IssueCategory; label: string }> = [
  { id: 'not_received', label: 'Order not received' },
  { id: 'incorrect_items', label: 'Incorrect items' },
  { id: 'missing_items', label: 'Missing items' },
  { id: 'damaged', label: 'Damaged items' },
  { id: 'other', label: 'Other issue' },
]

export type IssueReportStatus = 'open' | 'reviewed' | 'resolved'

export const ISSUE_STATUS_LABELS: Record<IssueReportStatus, string> = {
  open: 'Received',
  reviewed: 'Under review',
  resolved: 'Resolved',
}

export interface TrackingIssueReport {
  category: IssueCategory
  description: string
  status: IssueReportStatus
  resolutionNote: string | null
  createdAt: string
}

export interface TrackingOrder {
  orderReference: string
  shopName: string | null
  shopSlug: string | null
  customerName: string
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
  canConfirmReceipt: boolean
  canRequestCancellation: boolean
  cancellationPending: boolean
  items: TrackingItem[]
  history: TrackingHistoryEntry[]
  issueReports: TrackingIssueReport[]
}

export function trackingPath(token: string): string {
  return `/track/${encodeURIComponent(token.trim())}`
}

export function buildTrackingUrl(
  token: string,
  origin = window.location.origin,
  baseUrl = import.meta.env.BASE_URL,
): string {
  const basePath = normalizeBasePath(baseUrl)
  return `${origin.replace(/\/+$/, '')}${basePath}${trackingPath(token).replace(/^\//, '')}`
}

export function issueCategoryLabel(category: IssueCategory): string {
  return ISSUE_CATEGORIES.find((entry) => entry.id === category)?.label ?? 'Other issue'
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message: unknown }).message
    if (typeof message === 'string') return message
  }
  return ''
}

/**
 * Map tracking RPC errors to customer-facing copy. Invalid-token errors
 * stay generic (they must never reveal whether an order exists).
 */
export function getTrackingErrorMessage(error: unknown): string {
  const message = errorMessage(error)
  if (/tracking link isn'?t valid/i.test(message) || /42501/.test(message)) {
    return "This tracking link isn't valid. Please check the link you were given."
  }
  if (/too many issue reports/i.test(message)) {
    return 'Too many reports were sent recently for this order. Please contact the seller on WhatsApp instead.'
  }
  if (/receipt can only be confirmed/i.test(message)) {
    return 'Receipt can only be confirmed once your order is ready for collection or out for delivery.'
  }
  if (/can no longer be cancelled/i.test(message)) {
    return 'This order can no longer be cancelled.'
  }
  if (/fetch|network|failed to fetch/i.test(message)) {
    return 'We could not reach the server. Please check your connection and try again.'
  }
  if (/at most 1000 characters/i.test(message) || /valid issue category/i.test(message)) {
    return 'Please choose a category and describe the issue in at most 1000 characters.'
  }
  if (/at most 500 characters/i.test(message)) {
    return 'Please keep the reason to at most 500 characters.'
  }
  return 'Something went wrong. Please try again.'
}
