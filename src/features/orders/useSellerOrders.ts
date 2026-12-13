import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import type {
  FulfillmentMethod,
  OrderStatus,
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
  actor_kind: 'seller' | 'system'
  note: string | null
  created_at: string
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
      void queryClient.invalidateQueries({ queryKey: ['seller-order-counts'] })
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
