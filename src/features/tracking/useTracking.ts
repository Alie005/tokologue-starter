import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import type { FulfillmentMethod, OrderStatus } from '../orders/sellerOrders'
import type { IssueCategory, TrackingOrder } from './tracking'

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function toNumber(value: number | string): number {
  return Number(value)
}

interface RawTrackingItem {
  product_title: string
  variant_name: string | null
  quantity: number | string
  unit_price_minor: number | string
  currency: string
  line_total_minor: number | string
}

interface RawTrackingHistory {
  previous_status: OrderStatus | null
  new_status: OrderStatus
  actor_kind: 'seller' | 'system' | 'customer'
  note: string | null
  created_at: string
}

interface RawTrackingIssue {
  category: IssueCategory
  description: string
  status: 'open' | 'reviewed' | 'resolved'
  resolution_note: string | null
  created_at: string
}

interface RawTrackingOrder {
  order_reference: string
  shop_name: string | null
  shop_slug: string | null
  customer_name: string
  fulfillment_method: FulfillmentMethod
  delivery_details: Record<string, unknown> | null
  subtotal_minor: number | string
  delivery_fee_minor: number | string
  total_minor: number | string
  status: OrderStatus
  submitted_at: string
  accepted_at: string | null
  rejected_at: string | null
  processing_at: string | null
  ready_for_collection_at: string | null
  out_for_delivery_at: string | null
  completed_at: string | null
  cancelled_at: string | null
  cancellation_requested_at: string | null
  can_confirm_receipt: boolean
  can_request_cancellation: boolean
  cancellation_pending: boolean
  items: RawTrackingItem[]
  history: RawTrackingHistory[]
  issue_reports: RawTrackingIssue[]
}

function mapTrackingOrder(raw: RawTrackingOrder): TrackingOrder {
  return {
    orderReference: raw.order_reference,
    shopName: raw.shop_name,
    shopSlug: raw.shop_slug,
    customerName: raw.customer_name,
    fulfillmentMethod: raw.fulfillment_method,
    deliveryDetails: raw.delivery_details,
    subtotalMinor: toNumber(raw.subtotal_minor),
    deliveryFeeMinor: toNumber(raw.delivery_fee_minor),
    totalMinor: toNumber(raw.total_minor),
    status: raw.status,
    submittedAt: raw.submitted_at,
    acceptedAt: raw.accepted_at,
    rejectedAt: raw.rejected_at,
    processingAt: raw.processing_at,
    readyForCollectionAt: raw.ready_for_collection_at,
    outForDeliveryAt: raw.out_for_delivery_at,
    completedAt: raw.completed_at,
    cancelledAt: raw.cancelled_at,
    cancellationRequestedAt: raw.cancellation_requested_at,
    canConfirmReceipt: raw.can_confirm_receipt,
    canRequestCancellation: raw.can_request_cancellation,
    cancellationPending: raw.cancellation_pending,
    items: (raw.items ?? []).map((item) => ({
      productTitle: item.product_title,
      variantName: item.variant_name,
      quantity: toNumber(item.quantity),
      unitPriceMinor: toNumber(item.unit_price_minor),
      currency: item.currency,
      lineTotalMinor: toNumber(item.line_total_minor),
    })),
    history: (raw.history ?? []).map((entry) => ({
      previousStatus: entry.previous_status,
      newStatus: entry.new_status,
      actorKind: entry.actor_kind,
      note: entry.note,
      createdAt: entry.created_at,
    })),
    issueReports: (raw.issue_reports ?? []).map((report) => ({
      category: report.category,
      description: report.description,
      status: report.status,
      resolutionNote: report.resolution_note,
      createdAt: report.created_at,
    })),
  }
}

export function useTrackingOrder(token: string) {
  return useQuery({
    queryKey: ['tracking-order', token],
    enabled: Boolean(token),
    retry: false,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<TrackingOrder | null> => {
      const { data, error } = await requireClient().rpc('get_tracking_order', {
        p_token: token,
      })
      if (error) throw error
      if (data === null || data === undefined) return null
      return mapTrackingOrder(data as RawTrackingOrder)
    },
  })
}

function useTrackingMutation<TInput, TData = unknown>(
  mutationFn: (input: TInput) => Promise<TData>,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: (_data, input) => {
      const token = (input as { token: string }).token
      void queryClient.invalidateQueries({ queryKey: ['tracking-order', token] })
    },
  })
}

export function useConfirmTrackingReceipt() {
  return useTrackingMutation(async ({ token }: { token: string }) => {
    const { error } = await requireClient().rpc('confirm_tracking_receipt', {
      p_token: token,
    })
    if (error) throw error
  })
}

export function useRequestTrackingCancellation() {
  return useTrackingMutation(
    async ({ token, reason }: { token: string; reason: string }) => {
      const { error } = await requireClient().rpc('request_tracking_cancellation', {
        p_token: token,
        p_reason: reason.trim() === '' ? null : reason.trim(),
      })
      if (error) throw error
    },
  )
}

export function useSubmitTrackingIssue() {
  return useTrackingMutation(
    async ({
      token,
      category,
      description,
      submissionKey,
    }: {
      token: string
      category: IssueCategory
      description: string
      submissionKey: string
    }) => {
      const { data, error } = await requireClient().rpc('submit_tracking_issue', {
        p_token: token,
        p_category: category,
        p_description: description,
        p_submission_key: submissionKey,
      })
      if (error) throw error
      return (data ?? {}) as { received?: boolean; duplicate?: boolean }
    },
  )
}
