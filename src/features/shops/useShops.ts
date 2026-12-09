import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/auth-context'

export interface CreateShopInput {
  sellerAccountId: string
  name: string
}

export type ShopStatus =
  | 'draft'
  | 'published'
  | 'unlisted'
  | 'temporarily_closed'
  | 'suspended'
  | 'deleted'

export interface ShopRecord {
  id: string
  sellerAccountId: string
  name: string
  slug: string
  status: ShopStatus
  description: string | null
}

export interface PublicShopRecord {
  name: string
  slug: string
  description: string | null
  socialLinks: Record<string, string>
}

interface RawPublicShop {
  name: string
  slug: string
  description: string | null
  social_links: Record<string, string> | null
}

interface RawShop {
  id: string
  seller_account_id: string
  name: string
  slug: string
  status: ShopStatus
  description: string | null
}

function mapShop(raw: RawShop): ShopRecord {
  return {
    id: raw.id,
    sellerAccountId: raw.seller_account_id,
    name: raw.name,
    slug: raw.slug,
    status: raw.status,
    description: raw.description,
  }
}

function mapPublicShop(raw: RawPublicShop): PublicShopRecord {
  return {
    name: raw.name,
    slug: raw.slug,
    description: raw.description,
    socialLinks: raw.social_links ?? {},
  }
}

export function usePublicShop(slug: string) {
  return useQuery({
    queryKey: ['public-shop', slug],
    enabled: Boolean(slug) && Boolean(supabase),
    queryFn: async (): Promise<PublicShopRecord | null> => {
      if (!slug) {
        return null
      }
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }

      const { data, error } = await supabase.rpc('get_published_shop_by_slug', {
        p_slug: slug,
      })

      if (error) {
        throw error
      }

      const rows = (data as RawPublicShop[] | null) ?? []
      return rows.length > 0 ? mapPublicShop(rows[0]) : null
    },
  })
}

export function useShop(shopId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['shop', userId, shopId],
    enabled: Boolean(userId) && Boolean(shopId) && Boolean(supabase),
    queryFn: async (): Promise<ShopRecord> => {
      if (!userId) {
        throw new Error('You must be signed in to access this shop.')
      }
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }

      const { data, error } = await supabase
        .from('shops')
        .select('id, seller_account_id, name, slug, status, description')
        .eq('id', shopId)
        .maybeSingle()

      if (error) {
        throw error
      }
      if (!data) {
        throw new Error('This shop was not found or you do not have permission to access it.')
      }

      return mapShop(data as RawShop)
    },
  })
}

export function useShops(sellerAccountId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['shops', sellerAccountId, userId],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    queryFn: async (): Promise<ShopRecord[]> => {
      if (!userId) {
        throw new Error('You must be signed in to view shops.')
      }
      if (!sellerAccountId) {
        throw new Error('Select a seller account to view shops.')
      }
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }

      const { data, error } = await supabase
        .from('shops')
        .select('id, seller_account_id, name, slug, status, description')
        .eq('seller_account_id', sellerAccountId)
        .neq('status', 'deleted')
        .order('name', { ascending: true })

      if (error) {
        throw error
      }

      return ((data as RawShop[] | null) ?? []).map(mapShop)
    },
  })
}

export function useShopBySlug(sellerAccountId: string, slug: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['shop-by-slug', userId, sellerAccountId, slug],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(slug) && Boolean(supabase),
    queryFn: async (): Promise<ShopRecord | null> => {
      if (!userId) {
        throw new Error('You must be signed in to find a shop.')
      }
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }

      const { data, error } = await supabase
        .from('shops')
        .select('id, seller_account_id, name, slug, status, description')
        .eq('seller_account_id', sellerAccountId)
        .eq('slug', slug)
        .maybeSingle()

      if (error) {
        throw error
      }

      return data ? mapShop(data as RawShop) : null
    },
  })
}

export function useCreateShop() {
  const { user } = useAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ sellerAccountId, name }: CreateShopInput): Promise<ShopRecord> => {
      if (!user?.id) {
        throw new Error('You must be signed in to create a shop.')
      }
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }

      const trimmedName = name.trim()
      if (!trimmedName) {
        throw new Error('Enter a shop name.')
      }
      if (!sellerAccountId) {
        throw new Error('Select a seller account.')
      }

      const { data, error } = await supabase
        .from('shops')
        .insert({
          seller_account_id: sellerAccountId,
          name: trimmedName,
          status: 'draft',
        })
        .select('id, seller_account_id, name, slug, status, description')
        .single()

      if (error) {
        throw error
      }
      if (!data) {
        throw new Error('Shop creation did not return a shop record.')
      }

      return mapShop(data as RawShop)
    },
    onSuccess: async (shop) => {
      await queryClient.invalidateQueries({ queryKey: ['shops', shop.sellerAccountId] })
    },
  })
}

export interface UpdateShopInput {
  shopId: string
  name: string
  description: string | null
}

export interface PublishShopInput {
  shopId: string
}

export function useUpdateShop() {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ shopId, name, description }: UpdateShopInput): Promise<ShopRecord> => {
      if (!userId) {
        throw new Error('You must be signed in to edit a shop.')
      }
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }

      const trimmedName = name.trim()
      if (!trimmedName) {
        throw new Error('Enter a shop name.')
      }

      const { data, error } = await supabase
        .from('shops')
        .update({
          name: trimmedName,
          description: description?.trim() ? description : null,
        })
        .eq('id', shopId)
        .select('id, seller_account_id, name, slug, status, description')
        .single()

      if (error) {
        throw error
      }
      if (!data) {
        throw new Error('Shop update did not return a shop record.')
      }

      return mapShop(data as RawShop)
    },
    onSuccess: async (shop) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['shop', userId, shop.id] }),
        queryClient.invalidateQueries({
          queryKey: ['shop-by-slug', userId, shop.sellerAccountId, shop.slug],
        }),
        queryClient.invalidateQueries({ queryKey: ['shops', shop.sellerAccountId] }),
      ])
    },
  })
}

export function usePublishShop() {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ shopId }: PublishShopInput): Promise<ShopRecord> => {
      if (!userId) {
        throw new Error('You must be signed in to publish a shop.')
      }
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }

      const { data, error } = await supabase
        .from('shops')
        .update({ status: 'published' })
        .eq('id', shopId)
        .eq('status', 'draft')
        .select('id, seller_account_id, name, slug, status, description')
        .maybeSingle()

      if (error) {
        throw error
      }
      if (data) {
        return mapShop(data as RawShop)
      }

      const { data: currentData, error: currentError } = await supabase
        .from('shops')
        .select('id, seller_account_id, name, slug, status, description')
        .eq('id', shopId)
        .maybeSingle()

      if (currentError) {
        throw currentError
      }
      if (!currentData) {
        throw new Error('This shop was not found or you do not have permission to publish it.')
      }

      const currentShop = mapShop(currentData as RawShop)
      if (currentShop.status === 'published') {
        return currentShop
      }

      throw new Error('This shop is no longer a draft. Refresh the shop list before trying again.')
    },
    onSuccess: async (shop) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['shop', userId, shop.id] }),
        queryClient.invalidateQueries({
          queryKey: ['shop-by-slug', userId, shop.sellerAccountId, shop.slug],
        }),
        queryClient.invalidateQueries({ queryKey: ['shops', shop.sellerAccountId] }),
        queryClient.invalidateQueries({ queryKey: ['public-shop', shop.slug] }),
      ])
    },
    onError: async (_error, { shopId }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['shop', userId, shopId] }),
        queryClient.invalidateQueries({ queryKey: ['shop-by-slug', userId] }),
        queryClient.invalidateQueries({ queryKey: ['shops'] }),
      ])
    },
  })
}
