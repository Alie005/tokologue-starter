import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

export interface PublicShopCheckoutInfo {
  name: string
  slug: string
  status: 'published' | 'unlisted' | 'temporarily_closed'
  isExpired: boolean
  fulfillmentMethods: {
    delivery: boolean
    collection: boolean
  }
}

interface RawCheckoutInfo {
  name: string
  slug: string
  status: 'published' | 'unlisted' | 'temporarily_closed'
  is_expired: boolean
  fulfillment_methods: { delivery?: boolean; collection?: boolean } | null
}

export function usePublicShopCheckoutInfo(slug: string) {
  return useQuery({
    queryKey: ['public-shop-checkout-info', slug],
    enabled: Boolean(slug) && Boolean(supabase),
    queryFn: async (): Promise<PublicShopCheckoutInfo | null> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.rpc('get_public_shop_checkout_info', { p_slug: slug })
      if (error) throw error
      const row = ((data as RawCheckoutInfo[] | null) ?? [])[0]
      if (!row) return null
      return {
        name: row.name,
        slug: row.slug,
        status: row.status,
        isExpired: Boolean(row.is_expired),
        fulfillmentMethods: {
          delivery: Boolean(row.fulfillment_methods?.delivery),
          collection: Boolean(row.fulfillment_methods?.collection),
        },
      }
    },
  })
}
