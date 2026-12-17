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
  const pageSize = filters.pageSize ?? 24
  const search = filters.search?.trim() ?? ''

  return useQuery({
    queryKey: ['discovery-shops', search, pageSize],
    enabled: Boolean(supabase) && filters.enabled !== false,
    queryFn: async (): Promise<DiscoveryShopsResult> => {
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }

      const rows: RawDiscoveryShop[] = []
      let totalCount = 0
      let offset = 0
      while (true) {
        const { data, error } = await supabase.rpc('list_discovery_shops', {
          p_search: search ? search : null,
          p_limit: pageSize,
          p_offset: offset,
        })
        if (error) throw error

        const batch = (data as RawDiscoveryShop[] | null) ?? []
        if (offset === 0 && batch.length > 0) {
          totalCount = Number(batch[0].total_count)
        }
        if (batch.length === 0) break
        rows.push(...batch)
        if (rows.length >= totalCount) break
        offset += batch.length
      }

      const shops = rows
        .map(mapDiscoveryShop)
        .sort((left, right) =>
          left.name.localeCompare(right.name, undefined, { sensitivity: 'base' })
          || left.slug.localeCompare(right.slug),
        )
      return {
        shops,
        totalCount,
      }
    },
  })
}
