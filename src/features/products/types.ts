export type ProductStatus = 'draft' | 'published' | 'hidden' | 'archived' | 'deleted'

export type CatalogueSort = 'newest' | 'oldest' | 'name' | 'price_asc' | 'price_desc' | 'published'

export interface ProductRecord {
  id: string
  shopId: string
  title: string
  description: string | null
  priceMinor: number
  currency: string
  status: ProductStatus
  publishedAt: string | null
  archivedAt: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
  platformCategoryId: string | null
  shopCategoryId: string | null
}

export interface CatalogueProduct extends ProductRecord {
  platformCategoryName: string | null
  shopCategoryName: string | null
  primaryImagePath: string | null
  imageCount: number
  variantCount: number
  minVariantPriceMinor: number | null
}

export interface ProductListResult {
  products: CatalogueProduct[]
  totalCount: number
}

export interface PlatformCategory {
  id: string
  name: string
  slug: string
  description: string | null
  sortOrder: number
  isActive: boolean
}

export interface ShopCategory {
  id: string
  shopId: string
  name: string
  slug: string
  description: string | null
  sortOrder: number
  isActive: boolean
}

export interface ProductImageRecord {
  id: string
  productId: string
  storagePath: string
  originalFilename: string | null
  mimeType: string
  sizeBytes: number
  width: number
  height: number
  sortOrder: number
  isPrimary: boolean
  status: 'processing' | 'ready' | 'failed'
  altText: string | null
}

export interface ProductVariantRecord {
  id: string
  productId: string
  name: string
  sku: string | null
  attributes: Record<string, string>
  priceMinor: number | null
  currency: string
  sortOrder: number
  isActive: boolean
}

export interface PublicProduct {
  id: string
  shopId: string
  shopSlug: string
  title: string
  description: string | null
  priceMinor: number
  currency: string
  publishedAt: string | null
  createdAt: string
  platformCategoryId: string | null
  platformCategoryName: string | null
  shopCategoryId: string | null
  shopCategoryName: string | null
}

export interface PublicProductImage {
  id: string
  storagePath: string
  mimeType: string
  width: number
  height: number
  sortOrder: number
  isPrimary: boolean
  altText: string | null
}

export interface PublicProductVariant {
  id: string
  name: string
  sku: string | null
  attributes: Record<string, string>
  priceMinor: number | null
  currency: string
  sortOrder: number
}

export interface InventoryItemRecord {
  id: string
  shopId: string
  productId: string
  variantId: string | null
  isTracked: boolean
  quantityOnHand: number | null
  showStockToCustomers: boolean
  lowStockThreshold: number | null
  createdAt: string
  updatedAt: string
}

export type InventoryEventKind =
  | 'initial_stock'
  | 'manual_increase'
  | 'manual_decrease'
  | 'tracking_enabled'
  | 'tracking_disabled'
  | 'order_deduction'
  | 'stock_restoration'

export interface InventoryEventRecord {
  id: string
  inventoryItemId: string
  shopId: string
  productId: string
  variantId: string | null
  eventKind: InventoryEventKind
  quantityBefore: number | null
  quantityDelta: number | null
  quantityAfter: number | null
  reason: string | null
  actorKind: 'seller' | 'system'
  actorProfileId: string | null
  operationRef: string | null
  createdAt: string
}

export interface PublicAvailability {
  productId: string
  variantId: string | null
  isAvailable: boolean
  quantityOnHand: number | null
}
