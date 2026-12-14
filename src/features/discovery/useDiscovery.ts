import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

export interface DiscoveryShop {
  slug: string
  name: string
  description: string | null
  status: string
  publishedAt: string | null
  productCount: number
  isExpired: boolean
}

export interface DiscoveryShopsResult {
  shops: DiscoveryShop[]
  totalCount: number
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

export interface DiscoveryShopsFilters {
  search?: string
  page?: number
  pageSize?: number
  enabled?: boolean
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
