export interface CartItem {
  lineId: string
  productId: string
  variantId: string | null
  title: string
  variantName: string | null
  variantAttributes: Record<string, string>
  unitPriceMinor: number
  pendingUnitPriceMinor?: number | null
  quantity: number
  imagePath: string | null
}

export interface CartState {
  version: 1
  shopSlug: string
  shopName: string
  items: CartItem[]
  updatedAt: string
}

export interface CartSummary {
  itemCount: number
  subtotalMinor: number
}
