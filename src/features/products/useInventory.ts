import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import type {
  InventoryEventRecord,
  InventoryItemRecord,
  PublicAvailability,
} from './types'

const ITEM_FIELDS =
  'id, shop_id, product_id, variant_id, is_tracked, quantity_on_hand, show_stock_to_customers, low_stock_threshold, created_at, updated_at'
const EVENT_FIELDS =
  'id, inventory_item_id, shop_id, product_id, variant_id, event_kind, quantity_before, quantity_delta, quantity_after, reason, actor_kind, actor_profile_id, operation_ref, created_at'

interface RawInventoryItem {
  id: string
  shop_id: string
  product_id: string
  variant_id: string | null
  is_tracked: boolean
  quantity_on_hand: number | string | null
  show_stock_to_customers: boolean
  low_stock_threshold: number | string | null
  created_at: string
  updated_at: string
}

interface RawInventoryEvent {
  id: string
  inventory_item_id: string
  shop_id: string
  product_id: string
  variant_id: string | null
  event_kind: InventoryEventRecord['eventKind']
  quantity_before: number | string | null
  quantity_delta: number | string | null
  quantity_after: number | string | null
  reason: string | null
  actor_kind: 'seller' | 'system'
  actor_profile_id: string | null
  operation_ref: string | null
  created_at: string
}

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function toNumberOrNull(value: number | string | null): number | null {
  return value === null ? null : Number(value)
}

function mapItem(raw: RawInventoryItem): InventoryItemRecord {
  return {
    id: raw.id,
    shopId: raw.shop_id,
    productId: raw.product_id,
    variantId: raw.variant_id,
    isTracked: raw.is_tracked,
    quantityOnHand: toNumberOrNull(raw.quantity_on_hand),
    showStockToCustomers: raw.show_stock_to_customers,
    lowStockThreshold: toNumberOrNull(raw.low_stock_threshold),
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
  }
}

function mapEvent(raw: RawInventoryEvent): InventoryEventRecord {
  return {
    id: raw.id,
    inventoryItemId: raw.inventory_item_id,
    shopId: raw.shop_id,
    productId: raw.product_id,
    variantId: raw.variant_id,
    eventKind: raw.event_kind,
    quantityBefore: toNumberOrNull(raw.quantity_before),
    quantityDelta: toNumberOrNull(raw.quantity_delta),
    quantityAfter: toNumberOrNull(raw.quantity_after),
    reason: raw.reason,
    actorKind: raw.actor_kind,
    actorProfileId: raw.actor_profile_id,
    operationRef: raw.operation_ref,
    createdAt: raw.created_at,
  }
}

export function useProductInventory(productId: string) {
  return useQuery({
    queryKey: ['inventory-items', productId],
    enabled: Boolean(productId),
    queryFn: async (): Promise<InventoryItemRecord[]> => {
      const { data, error } = await requireClient()
        .from('inventory_items')
        .select(ITEM_FIELDS)
        .eq('product_id', productId)
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []).map((row) => mapItem(row as RawInventoryItem))
    },
  })
}

export function useShopInventory(shopId: string) {
  return useQuery({
    queryKey: ['inventory-items', 'shop', shopId],
    enabled: Boolean(shopId),
    queryFn: async (): Promise<InventoryItemRecord[]> => {
      const { data, error } = await requireClient()
        .from('inventory_items')
        .select(ITEM_FIELDS)
        .eq('shop_id', shopId)
      if (error) throw error
      return (data ?? []).map((row) => mapItem(row as RawInventoryItem))
    },
  })
}

export function useInventoryEvents(itemId: string | null) {
  return useQuery({
    queryKey: ['inventory-events', itemId],
    enabled: Boolean(itemId),
    queryFn: async (): Promise<InventoryEventRecord[]> => {
      const { data, error } = await requireClient()
        .from('inventory_events')
        .select(EVENT_FIELDS)
        .eq('inventory_item_id', itemId as string)
        .order('created_at', { ascending: false })
        .limit(50)
      if (error) throw error
      return (data ?? []).map((row) => mapEvent(row as RawInventoryEvent))
    },
  })
}

export interface SetInventoryTrackingInput {
  productId: string
  variantId: string | null
  isTracked: boolean
  initialQuantity: number | null
  showStockToCustomers: boolean
}

export function useSetInventoryTracking() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: SetInventoryTrackingInput): Promise<InventoryItemRecord> => {
      const { data, error } = await requireClient().rpc('set_inventory_tracking', {
        p_product_id: input.productId,
        p_variant_id: input.variantId,
        p_is_tracked: input.isTracked,
        p_initial_quantity: input.initialQuantity,
        p_show_to_customers: input.showStockToCustomers,
      })
      if (error) throw error
      const row = Array.isArray(data) ? data[0] : data
      return mapItem(row as RawInventoryItem)
    },
    onSuccess: (_item, input) => {
      void queryClient.invalidateQueries({ queryKey: ['inventory-items', input.productId] })
      void queryClient.invalidateQueries({ queryKey: ['inventory-items', 'shop'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory-events'] })
    },
  })
}

export function useAdjustInventory() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      itemId: string
      delta: number
      reason: string
    }): Promise<InventoryItemRecord> => {
      const { data, error } = await requireClient().rpc('adjust_inventory', {
        p_item_id: input.itemId,
        p_delta: input.delta,
        p_reason: input.reason,
      })
      if (error) throw error
      const row = Array.isArray(data) ? data[0] : data
      return mapItem(row as RawInventoryItem)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory-items'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory-events'] })
    },
  })
}

export function usePublicAvailability(shopSlug: string) {
  return useQuery({
    queryKey: ['public-availability', shopSlug],
    enabled: Boolean(shopSlug),
    queryFn: async (): Promise<PublicAvailability[]> => {
      const { data, error } = await requireClient().rpc('list_public_availability', {
        p_shop_slug: shopSlug,
      })
      if (error) throw error
      return ((data ?? []) as Array<{
        product_id: string
        variant_id: string | null
        is_available: boolean
        quantity_on_hand: number | string | null
      }>).map((row) => ({
        productId: row.product_id,
        variantId: row.variant_id,
        isAvailable: row.is_available,
        quantityOnHand: toNumberOrNull(row.quantity_on_hand),
      }))
    },
  })
}
