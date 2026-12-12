import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

export type DiscoveryTab = 'products' | 'shops'
export type DiscoverySort = 'newest' | 'oldest' | 'name' | 'price_asc' | 'price_desc'

export interface DiscoveryProduct {
  id: string
  title: string
  description: string | null
  priceMinor: number
  currency: string
  publishedAt: string | null
  createdAt: string
  platformCategoryId: string | null
  platformCategoryName: string | null
  primaryImagePath: string | null
  imageCount: number
  variantCount: number
  minVariantPriceMinor: number | null
  shopSlug: string
  shopName: string
  shopIsExpired: boolean
  isOutOfStock: boolean
  quantityOnHand: number | null
}

export interface DiscoveryShop {
  slug: string
  name: string
  description: string | null
  status: string
  publishedAt: string | null
  productCount: number
  isExpired: boolean
}

export interface DiscoveryProductsResult {
  products: DiscoveryProduct[]
  totalCount: number
}

export interface DiscoveryShopsResult {
  shops: DiscoveryShop[]
  totalCount: number
}

interface RawDiscoveryProduct {
  product_id: string
  title: string
  description: string | null
  price_minor: number | string
  currency: string
  published_at: string | null
  created_at: string
  platform_category_id: string | null
  platform_category_name: string | null
  primary_image_path: string | null
  image_count: number | string
  variant_count: number | string
  min_variant_price_minor: number | string | null
  shop_slug: string
  shop_name: string
  shop_is_expired?: boolean | null
  is_out_of_stock: boolean
  quantity_on_hand: number | string | null
  total_count: number | string
}

interface RawDiscoveryShop {
  slug: string
  name: string
  description: string | null
  status: string
  published_at: string | null
  product_count: number | string
  is_expired?: boolean | null
  total_count: number | string
}

export interface DiscoveryProductsFilters {
  search?: string
  platformCategoryId?: string | null
  sort?: DiscoverySort
  page?: number
  pageSize?: number
  enabled?: boolean
}

export interface DiscoveryShopsFilters {
  search?: string
  page?: number
  pageSize?: number
  enabled?: boolean
}

function mapDiscoveryProduct(raw: RawDiscoveryProduct): DiscoveryProduct {
  return {
    id: raw.product_id,
    title: raw.title,
    description: raw.description,
    priceMinor: Number(raw.price_minor),
    currency: raw.currency,
    publishedAt: raw.published_at,
    createdAt: raw.created_at,
    platformCategoryId: raw.platform_category_id,
    platformCategoryName: raw.platform_category_name,
    primaryImagePath: raw.primary_image_path,
    imageCount: Number(raw.image_count),
    variantCount: Number(raw.variant_count),
    minVariantPriceMinor: raw.min_variant_price_minor === null ? null : Number(raw.min_variant_price_minor),
    shopSlug: raw.shop_slug,
    shopName: raw.shop_name,
    shopIsExpired: Boolean(raw.shop_is_expired),
    isOutOfStock: raw.is_out_of_stock,
    quantityOnHand: raw.quantity_on_hand === null ? null : Number(raw.quantity_on_hand),
  }
}

function mapDiscoveryShop(raw: RawDiscoveryShop): DiscoveryShop {
  return {
    slug: raw.slug,
    name: raw.name,
    description: raw.description,
    status: raw.status,
    publishedAt: raw.published_at,
    productCount: Number(raw.product_count),
    isExpired: Boolean(raw.is_expired),
  }
}

export function useDiscoveryProducts(filters: DiscoveryProductsFilters = {}) {
  const page = filters.page ?? 0
  const pageSize = filters.pageSize ?? 24
  const search = filters.search?.trim() ?? ''
  const sort = filters.sort ?? 'newest'

  return useQuery({
    queryKey: [
      'discovery-products',
      search,
      filters.platformCategoryId ?? null,
      sort,
      page,
      pageSize,
    ],
    enabled: Boolean(supabase) && filters.enabled !== false,
    queryFn: async (): Promise<DiscoveryProductsResult> => {
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }

      const { data, error } = await supabase.rpc('search_discovery_products', {
        p_search: search ? search : null,
        p_platform_category_id: filters.platformCategoryId ?? null,
        p_sort: sort,
        p_limit: pageSize,
        p_offset: page * pageSize,
      })
      if (error) throw error

      const rows = (data as RawDiscoveryProduct[] | null) ?? []
      return {
        products: rows.map(mapDiscoveryProduct),
        totalCount: rows.length > 0 ? Number(rows[0].total_count) : 0,
      }
    },
  })
}

export function useDiscoveryShops(filters: DiscoveryShopsFilters = {}) {
  const page = filters.page ?? 0
  const pageSize = filters.pageSize ?? 24
  const search = filters.search?.trim() ?? ''

  return useQuery({
    queryKey: ['discovery-shops', search, page, pageSize],
    enabled: Boolean(supabase) && filters.enabled !== false,
    queryFn: async (): Promise<DiscoveryShopsResult> => {
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }

      const { data, error } = await supabase.rpc('list_discovery_shops', {
        p_search: search ? search : null,
        p_limit: pageSize,
        p_offset: page * pageSize,
      })
      if (error) throw error

      const rows = (data as RawDiscoveryShop[] | null) ?? []
      return {
        shops: rows.map(mapDiscoveryShop),
        totalCount: rows.length > 0 ? Number(rows[0].total_count) : 0,
      }
    },
  })
}
