import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import type {
  FulfillmentMethod,
  OrderIssueReport,
  OrderStatus,
  OrderTrackingSummary,
  SellerOrderDetail,
  SellerOrderListItem,
} from './sellerOrders'

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function toNumber(value: number | string): number {
  return Number(value)
}

interface RawListRow {
  order_id: string
  order_reference: string
  shop_id: string
  shop_name: string
  customer_name: string
  customer_whatsapp: string
  fulfillment_method: FulfillmentMethod
  status: OrderStatus
  subtotal_minor: number | string
  delivery_fee_minor: number | string
  total_minor: number | string
  item_count: number | string
  submitted_at: string
  total_count: number | string
}

function mapListItem(raw: RawListRow): SellerOrderListItem {
  return {
    orderId: raw.order_id,
    orderReference: raw.order_reference,
    shopId: raw.shop_id,
    shopName: raw.shop_name,
    customerName: raw.customer_name,
    customerWhatsapp: raw.customer_whatsapp,
    fulfillmentMethod: raw.fulfillment_method,
    status: raw.status,
    subtotalMinor: toNumber(raw.subtotal_minor),
    deliveryFeeMinor: toNumber(raw.delivery_fee_minor),
    totalMinor: toNumber(raw.total_minor),
    itemCount: toNumber(raw.item_count),
    submittedAt: raw.submitted_at,
    totalCount: toNumber(raw.total_count),
  }
}

export interface SellerOrderListFilters {
  shopId: string
  status: OrderStatus | null
  fulfillmentMethod: FulfillmentMethod | null
  search: string
  submittedFrom: string | null
  submittedTo: string | null
  limit: number
  offset: number
}

export interface SellerOrderListPage {
  items: SellerOrderListItem[]
  totalCount: number
}

export function useSellerOrders(filters: SellerOrderListFilters) {
  return useQuery({
    queryKey: ['seller-orders', filters],
    enabled: Boolean(filters.shopId),
    queryFn: async (): Promise<SellerOrderListPage> => {
      const { data, error } = await requireClient().rpc('list_seller_orders', {
        p_shop_id: filters.shopId,
        p_status: filters.status,
        p_fulfillment_method: filters.fulfillmentMethod,
        p_search: filters.search.trim() === '' ? null : filters.search.trim(),
        p_submitted_from: filters.submittedFrom,
        p_submitted_to: filters.submittedTo,
        p_limit: filters.limit,
        p_offset: filters.offset,
      })
      if (error) throw error
      const items = ((data ?? []) as RawListRow[]).map(mapListItem)
      return { items, totalCount: items[0]?.totalCount ?? 0 }
    },
  })
}

export interface SellerOrderListAllFilters {
  shopId: string | null
  status: OrderStatus | null
  fulfillmentMethod: FulfillmentMethod | null
  search: string
  submittedFrom: string | null
  submittedTo: string | null
  limit: number
  offset: number
  enabled?: boolean
}

export function useSellerOrdersAll(filters: SellerOrderListAllFilters) {
  return useQuery({
    queryKey: ['seller-orders-all', filters],
    enabled: filters.enabled ?? true,
    queryFn: async (): Promise<SellerOrderListPage> => {
      const { data, error } = await requireClient().rpc('list_seller_orders_all', {
        p_shop_id: filters.shopId,
        p_status: filters.status,
        p_fulfillment_method: filters.fulfillmentMethod,
        p_search: filters.search.trim() === '' ? null : filters.search.trim(),
        p_submitted_from: filters.submittedFrom,
        p_submitted_to: filters.submittedTo,
        p_limit: filters.limit,
        p_offset: filters.offset,
      })
      if (error) throw error
      const items = ((data ?? []) as RawListRow[]).map(mapListItem)
      return { items, totalCount: items[0]?.totalCount ?? 0 }
    },
  })
}

export function useSellerOrderCountsAll(shopId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['seller-order-counts-all', shopId],
    enabled,
    queryFn: async (): Promise<Partial<Record<OrderStatus, number>>> => {
      const { data, error } = await requireClient().rpc('get_seller_order_counts_all', {
        p_shop_id: shopId,
      })
      if (error) throw error
      const counts: Partial<Record<OrderStatus, number>> = {}
      for (const row of (data ?? []) as Array<{ status: OrderStatus; order_count: number | string }>) {
        counts[row.status] = toNumber(row.order_count)
      }
      return counts
    },
  })
}

export interface SellerManageableShop {
  id: string
  name: string
}

/** Shops the signed-in seller may manage (RLS-scoped), for the shop filter. */
export function useSellerManageableShops() {
  return useQuery({
    queryKey: ['seller-manageable-shops'],
    queryFn: async (): Promise<SellerManageableShop[]> => {
      const { data, error } = await requireClient()
        .from('shops')
        .select('id, name')
        .neq('status', 'deleted')
        .order('name', { ascending: true })
      if (error) throw error
      return ((data as Array<{ id: string; name: string }> | null) ?? []).map((row) => ({
        id: row.id,
        name: row.name,
      }))
    },
  })
}

export function useSellerOrderCounts(shopId: string) {
  return useQuery({
    queryKey: ['seller-order-counts', shopId],
    enabled: Boolean(shopId),
    queryFn: async (): Promise<Partial<Record<OrderStatus, number>>> => {
      const { data, error } = await requireClient().rpc('get_seller_order_counts', {
        p_shop_id: shopId,
      })
      if (error) throw error
      const counts: Partial<Record<OrderStatus, number>> = {}
      for (const row of (data ?? []) as Array<{ status: OrderStatus; order_count: number | string }>) {
        counts[row.status] = toNumber(row.order_count)
      }
      return counts
    },
  })
}

interface RawDetailItem {
  order_item_id: string
  product_id: string
  variant_id: string | null
  product_title: string
  variant_name: string | null
  variant_attributes: Record<string, unknown> | null
  quantity: number | string
  unit_price_minor: number | string
  currency: string
  line_total_minor: number | string
}

interface RawDetailHistory {
  previous_status: OrderStatus | null
  new_status: OrderStatus
  actor_kind: 'seller' | 'system' | 'customer'
  note: string | null
  created_at: string
}

interface RawIssueReport {
  id: string
  category: string
  description: string
  status: OrderIssueReport['status']
  resolution_note: string | null
  handled_at: string | null
  created_at: string
  updated_at: string
}

interface RawTrackingSummary {
  is_active?: boolean
  active_created_at?: string | null
  last_revoked_at?: string | null
  tokens_issued?: number | string
}

interface RawDetail {
  order_id: string
  order_reference: string
  shop_id: string
  shop_name: string
  shop_slug: string
  customer_name: string
  customer_whatsapp: string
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
  cancellation_return_status: OrderStatus | null
  updated_at: string
  items: RawDetailItem[]
  history: RawDetailHistory[]
  issue_reports?: RawIssueReport[]
  tracking?: RawTrackingSummary
}

export const EMPTY_TRACKING_SUMMARY: OrderTrackingSummary = {
  isActive: false,
  activeCreatedAt: null,
  lastRevokedAt: null,
  tokensIssued: 0,
}

function mapTrackingSummary(raw: RawTrackingSummary | undefined): OrderTrackingSummary {
  if (!raw || typeof raw !== 'object') return EMPTY_TRACKING_SUMMARY
  return {
    isActive: raw.is_active === true,
    activeCreatedAt: raw.active_created_at ?? null,
    lastRevokedAt: raw.last_revoked_at ?? null,
    tokensIssued: raw.tokens_issued === undefined ? 0 : toNumber(raw.tokens_issued),
  }
}

function mapDetail(raw: RawDetail): SellerOrderDetail {
  return {
    orderId: raw.order_id,
    orderReference: raw.order_reference,
    shopId: raw.shop_id,
    shopName: raw.shop_name,
    shopSlug: raw.shop_slug,
    customerName: raw.customer_name,
    customerWhatsapp: raw.customer_whatsapp,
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
    cancellationReturnStatus: raw.cancellation_return_status,
    updatedAt: raw.updated_at,
    items: (raw.items ?? []).map((item) => ({
      orderItemId: item.order_item_id,
      productId: item.product_id,
      variantId: item.variant_id,
      productTitle: item.product_title,
      variantName: item.variant_name,
      variantAttributes: item.variant_attributes,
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
      id: report.id,
      category: report.category,
      description: report.description,
      status: report.status,
      resolutionNote: report.resolution_note,
      handledAt: report.handled_at,
      createdAt: report.created_at,
      updatedAt: report.updated_at,
    })),
    tracking: mapTrackingSummary(raw.tracking),
  }
}

export function useSellerOrderDetail(orderId: string) {
  return useQuery({
    queryKey: ['seller-order', orderId],
    enabled: Boolean(orderId),
    queryFn: async (): Promise<SellerOrderDetail> => {
      const { data, error } = await requireClient().rpc('get_seller_order_detail', {
        p_order_id: orderId,
      })
      if (error) throw error
      return mapDetail(data as RawDetail)
    },
  })
}

function useOrderMutation<TInput>(
  mutationFn: (input: TInput) => Promise<unknown>,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: (_data, input) => {
      const orderId = (input as { orderId: string }).orderId
      void queryClient.invalidateQueries({ queryKey: ['seller-order', orderId] })
      void queryClient.invalidateQueries({ queryKey: ['seller-orders'] })
      void queryClient.invalidateQueries({ queryKey: ['seller-orders-all'] })
      void queryClient.invalidateQueries({ queryKey: ['seller-order-counts'] })
      void queryClient.invalidateQueries({ queryKey: ['seller-order-counts-all'] })
    },
  })
}

export function useAcceptOrder() {
  return useOrderMutation(async ({ orderId }: { orderId: string }) => {
    const { error } = await requireClient().rpc('accept_order', { p_order_id: orderId })
    if (error) throw error
  })
}

export function useRejectOrder() {
  return useOrderMutation(async ({ orderId, reason }: { orderId: string; reason: string }) => {
    const { error } = await requireClient().rpc('reject_order', {
      p_order_id: orderId,
      p_reason: reason,
    })
    if (error) throw error
  })
}

export function useTransitionOrder() {
  return useOrderMutation(
    async ({
      orderId,
      toStatus,
      note,
    }: {
      orderId: string
      toStatus: 'processing' | 'ready_for_collection' | 'out_for_delivery' | 'completed'
      note: string | null
    }) => {
      const { error } = await requireClient().rpc('transition_order_status', {
        p_order_id: orderId,
        p_to_status: toStatus,
        p_note: note,
      })
      if (error) throw error
    },
  )
}

export function useRequestOrderCancellation() {
  return useOrderMutation(async ({ orderId, note }: { orderId: string; note: string | null }) => {
    const { error } = await requireClient().rpc('request_order_cancellation', {
      p_order_id: orderId,
      p_note: note,
    })
    if (error) throw error
  })
}

export function useApproveOrderCancellation() {
  return useOrderMutation(async ({ orderId, note }: { orderId: string; note: string | null }) => {
    const { error } = await requireClient().rpc('approve_order_cancellation', {
      p_order_id: orderId,
      p_note: note,
    })
    if (error) throw error
  })
}

export function useRejectOrderCancellation() {
  return useOrderMutation(async ({ orderId, note }: { orderId: string; note: string | null }) => {
    const { error } = await requireClient().rpc('reject_order_cancellation', {
      p_order_id: orderId,
      p_note: note,
    })
    if (error) throw error
  })
}

export function useCancelOrder() {
  return useOrderMutation(async ({ orderId, reason }: { orderId: string; reason: string }) => {
    const { error } = await requireClient().rpc('cancel_order', {
      p_order_id: orderId,
      p_reason: reason,
    })
    if (error) throw error
  })
}

// --- Phase 9: tracking-link management + issue reports ---------------------
// Raw tokens exist only as the issuance mutations' return values in the
// detail page's local state; they are never stored in query cache, the
// order detail model, or any list response.

export function useOrderTrackingStatus(orderId: string) {
  return useQuery({
    queryKey: ['order-tracking', orderId],
    enabled: Boolean(orderId),
    queryFn: async (): Promise<OrderTrackingSummary> => {
      const { data, error } = await requireClient().rpc('get_order_tracking_status', {
        p_order_id: orderId,
      })
      if (error) throw error
      const row = Array.isArray(data) ? data[0] : data
      return mapTrackingSummary((row ?? undefined) as RawTrackingSummary | undefined)
    },
  })
}

function tokenFromRpcData(data: unknown): string {
  if (typeof data === 'string' && data !== '') return data
  if (Array.isArray(data) && typeof data[0] === 'string' && data[0] !== '') return data[0]
  if (
    typeof data === 'object' &&
    data !== null &&
    'tracking_token' in data &&
    typeof (data as { tracking_token: unknown }).tracking_token === 'string'
  ) {
    return (data as { tracking_token: string }).tracking_token
  }
  throw new Error('The tracking link could not be created. Please try again.')
}

function useTrackingLinkMutation(mutationFn: (orderId: string) => Promise<string>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: (_data, orderId) => {
      void queryClient.invalidateQueries({ queryKey: ['seller-order', orderId] })
      void queryClient.invalidateQueries({ queryKey: ['order-tracking', orderId] })
    },
  })
}

export function useIssueOrderTrackingToken() {
  return useTrackingLinkMutation(async (orderId: string) => {
    const { data, error } = await requireClient().rpc('issue_order_tracking_token', {
      p_order_id: orderId,
    })
    if (error) throw error
    return tokenFromRpcData(data)
  })
}

export function useReissueOrderTrackingToken() {
  return useTrackingLinkMutation(async (orderId: string) => {
    const { data, error } = await requireClient().rpc('reissue_order_tracking_token', {
      p_order_id: orderId,
    })
    if (error) throw error
    return tokenFromRpcData(data)
  })
}

export function useRevokeOrderTrackingToken() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (orderId: string) => {
      const { error } = await requireClient().rpc('revoke_order_tracking_token', {
        p_order_id: orderId,
      })
      if (error) throw error
    },
    onSuccess: (_data, orderId) => {
      void queryClient.invalidateQueries({ queryKey: ['seller-order', orderId] })
      void queryClient.invalidateQueries({ queryKey: ['order-tracking', orderId] })
    },
  })
}

export function useSetOrderIssueReportStatus() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      reportId,
      status,
      resolutionNote,
    }: {
      reportId: string
      status: 'open' | 'reviewed' | 'resolved'
      resolutionNote: string | null
      orderId: string
    }) => {
      const { error } = await requireClient().rpc('set_order_issue_report_status', {
        p_report_id: reportId,
        p_status: status,
        p_resolution_note: resolutionNote,
      })
      if (error) throw error
    },
    onSuccess: (_data, input) => {
      void queryClient.invalidateQueries({ queryKey: ['seller-order', input.orderId] })
    },
  })
}
