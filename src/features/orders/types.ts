export interface OrderConfirmation {
  orderId: string
  orderReference: string
  status: string
  totalMinor: number
  shopName: string
  shopSlug: string
  customerName: string
  customerWhatsapp: string
  fulfillmentMethod: 'delivery' | 'collection'
  deliveryArea: string | null
  deliveryNotes: string | null
  items: Array<{
    lineId: string
    title: string
    variantLabel: string | null
    quantity: number
    unitPriceMinor: number
    lineTotalMinor: number
  }>
  subtotalMinor: number
  submittedAt: string
  priceAcknowledged: boolean
  /** Raw tracking token returned once by create_order; null on idempotent replay. */
  trackingToken?: string | null
}
