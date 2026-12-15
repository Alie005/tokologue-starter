import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/auth-context'

function requireSupabase() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

export interface SalesSummaryRow {
  shopId: string
  shopName: string
  orderCount: number
  itemQuantity: number
  grossMinor: number
  completedGrossMinor: number
  cancelledCount: number
  rejectedCount: number
}

interface RawSummaryRow {
  shop_id: string
  shop_name: string
  order_count: number | string
  item_quantity: number | string
  gross_minor: number | string
  completed_gross_minor: number | string
  cancelled_count: number | string
  rejected_count: number | string
}

export interface SalesLedgerRow {
  orderId: string
  orderReference: string | null
  shopId: string
  shopName: string
  customerName: string
  customerWhatsapp: string
  fulfillmentMethod: string
  status: string
  totalMinor: number
  submittedAt: string
  itemCount: number
  itemQuantity: number
}

interface RawLedgerRow {
  order_id: string
  order_reference: string | null
  shop_id: string
  shop_name: string
  customer_name: string
  customer_whatsapp: string
  fulfillment_method: string
  status: string
  total_minor: number | string
  submitted_at: string
  item_count: number | string
  item_quantity: number | string
}

export interface SalesFilters {
  shopId: string | null
  fromIso: string | null
  toIso: string | null
  status: string | null
}

export function dateInputToIso(value: string, endOfDay: boolean): string | null {
  if (!value) return null
  const date = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return null
  if (endOfDay) date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString()
}

export function useSalesSummary(sellerAccountId: string, filters: SalesFilters) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['sales-summary', userId, sellerAccountId, filters.fromIso ?? '', filters.toIso ?? ''],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    queryFn: async (): Promise<SalesSummaryRow[]> => {
      const client = requireSupabase()
      const { data, error } = await client.rpc('get_sales_summary', {
        p_account_id: sellerAccountId,
        p_from: filters.fromIso,
        p_to: filters.toIso,
      })
      if (error) throw error
      return ((data as RawSummaryRow[] | null) ?? []).map((row) => ({
        shopId: row.shop_id,
        shopName: row.shop_name,
        orderCount: Number(row.order_count),
        itemQuantity: Number(row.item_quantity),
        grossMinor: Number(row.gross_minor),
        completedGrossMinor: Number(row.completed_gross_minor),
        cancelledCount: Number(row.cancelled_count),
        rejectedCount: Number(row.rejected_count),
      }))
    },
  })
}

export function useSalesLedger(
  sellerAccountId: string,
  filters: SalesFilters,
  offset: number,
  pageSize = 25,
) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: [
      'sales-ledger',
      userId,
      sellerAccountId,
      filters.shopId ?? '',
      filters.fromIso ?? '',
      filters.toIso ?? '',
      filters.status ?? '',
      offset,
    ],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    queryFn: async (): Promise<SalesLedgerRow[]> => {
      const client = requireSupabase()
      const { data, error } = await client.rpc('list_sales_ledger', {
        p_account_id: sellerAccountId,
        p_shop_id: filters.shopId,
        p_from: filters.fromIso,
        p_to: filters.toIso,
        p_status: filters.status,
        p_limit: pageSize,
        p_offset: offset,
      })
      if (error) throw error
      return ((data as RawLedgerRow[] | null) ?? []).map((row) => ({
        orderId: row.order_id,
        orderReference: row.order_reference,
        shopId: row.shop_id,
        shopName: row.shop_name,
        customerName: row.customer_name,
        customerWhatsapp: row.customer_whatsapp,
        fulfillmentMethod: row.fulfillment_method,
        status: row.status,
        totalMinor: Number(row.total_minor),
        submittedAt: row.submitted_at,
        itemCount: Number(row.item_count),
        itemQuantity: Number(row.item_quantity),
      }))
    },
  })
}

export function useExportSalesCsv() {
  return useMutation({
    mutationFn: async (input: { sellerAccountId: string; filters: SalesFilters }) => {
      const client = requireSupabase()
      const { data, error } = await client.rpc('export_sales_ledger_csv', {
        p_account_id: input.sellerAccountId,
        p_shop_id: input.filters.shopId,
        p_from: input.filters.fromIso,
        p_to: input.filters.toIso,
        p_status: input.filters.status,
      })
      if (error) throw error
      return (data as string | null) ?? ''
    },
  })
}
