import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/auth-context'

export interface CreateShopInput {
  sellerAccountId: string
  name: string
}

export interface CreatedShop {
  id: string
  sellerAccountId: string
  name: string
  slug: string
  status: string
}

interface RawShop {
  id: string
  seller_account_id: string
  name: string
  slug: string
  status: string
}

export function useCreateShop() {
  const { user } = useAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ sellerAccountId, name }: CreateShopInput): Promise<CreatedShop> => {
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
        .select('id, seller_account_id, name, slug, status')
        .single()

      if (error) {
        throw error
      }
      if (!data) {
        throw new Error('Shop creation did not return a shop record.')
      }

      const shop = data as RawShop
      return {
        id: shop.id,
        sellerAccountId: shop.seller_account_id,
        name: shop.name,
        slug: shop.slug,
        status: shop.status,
      }
    },
    onSuccess: async (shop) => {
      await queryClient.invalidateQueries({ queryKey: ['shops', shop.sellerAccountId] })
    },
  })
}
