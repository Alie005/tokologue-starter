import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/auth-context'
import type { PlatformCategory, ShopCategory } from './types'

interface RawPlatformCategory {
  id: string
  name: string
  slug: string
  description: string | null
  sort_order: number
  is_active: boolean
}

interface RawShopCategory {
  id: string
  shop_id: string
  name: string
  slug: string
  description: string | null
  sort_order: number
  is_active: boolean
}

const PLATFORM_CATEGORY_FIELDS = 'id, name, slug, description, sort_order, is_active'
const SHOP_CATEGORY_FIELDS = 'id, shop_id, name, slug, description, sort_order, is_active'

function mapPlatformCategory(raw: RawPlatformCategory): PlatformCategory {
  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug,
    description: raw.description,
    sortOrder: raw.sort_order,
    isActive: raw.is_active,
  }
}

function mapShopCategory(raw: RawShopCategory): ShopCategory {
  return {
    id: raw.id,
    shopId: raw.shop_id,
    name: raw.name,
    slug: raw.slug,
    description: raw.description,
    sortOrder: raw.sort_order,
    isActive: raw.is_active,
  }
}

export function usePlatformCategories() {
  return useQuery({
    queryKey: ['platform-categories'],
    enabled: Boolean(supabase),
    queryFn: async (): Promise<PlatformCategory[]> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase
        .from('platform_categories')
        .select(PLATFORM_CATEGORY_FIELDS)
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true })
      if (error) throw error
      return ((data as RawPlatformCategory[] | null) ?? []).map(mapPlatformCategory)
    },
  })
}

export function useShopCategories(shopId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['shop-categories', userId, shopId],
    enabled: Boolean(userId) && Boolean(shopId) && Boolean(supabase),
    queryFn: async (): Promise<ShopCategory[]> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      if (!userId) throw new Error('You must be signed in to view categories.')
      const { data, error } = await supabase
        .from('shop_categories')
        .select(SHOP_CATEGORY_FIELDS)
        .eq('shop_id', shopId)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true })
      if (error) throw error
      return ((data as RawShopCategory[] | null) ?? []).map(mapShopCategory)
    },
  })
}

export interface CreateShopCategoryInput {
  shopId: string
  name: string
  slug: string
  description: string | null
  sortOrder: number
}

export function useCreateShopCategory() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: CreateShopCategoryInput): Promise<ShopCategory> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase
        .from('shop_categories')
        .insert({
          shop_id: input.shopId,
          name: input.name.trim(),
          slug: input.slug.trim(),
          description: input.description?.trim() ? input.description : null,
          sort_order: input.sortOrder,
          is_active: true,
        })
        .select(SHOP_CATEGORY_FIELDS)
        .single()
      if (error) throw error
      if (!data) throw new Error('Category creation did not return a category.')
      return mapShopCategory(data as RawShopCategory)
    },
    onSuccess: async (_category, input) => {
      await queryClient.invalidateQueries({ queryKey: ['shop-categories', undefined, input.shopId] })
      await queryClient.invalidateQueries({ queryKey: ['shop-categories'] })
    },
  })
}

export interface UpdateShopCategoryInput {
  categoryId: string
  shopId: string
  name: string
  slug: string
  description: string | null
  sortOrder: number
  isActive: boolean
}

export function useUpdateShopCategory() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: UpdateShopCategoryInput): Promise<ShopCategory> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase
        .from('shop_categories')
        .update({
          name: input.name.trim(),
          slug: input.slug.trim(),
          description: input.description?.trim() ? input.description : null,
          sort_order: input.sortOrder,
          is_active: input.isActive,
        })
        .eq('id', input.categoryId)
        .select(SHOP_CATEGORY_FIELDS)
        .maybeSingle()
      if (error) throw error
      if (!data) {
        throw new Error('This category was not found or you do not have permission to edit it.')
      }
      return mapShopCategory(data as RawShopCategory)
    },
    onSuccess: async (_category, input) => {
      await queryClient.invalidateQueries({ queryKey: ['shop-categories'] })
      void input
    },
  })
}

export function useDeleteShopCategory() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ categoryId }: { categoryId: string }) => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { error } = await supabase.from('shop_categories').delete().eq('id', categoryId)
      if (error) throw error
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['shop-categories'] })
    },
  })
}
