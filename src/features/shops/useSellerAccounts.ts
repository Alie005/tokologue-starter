import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/auth-context'

export type SellerAccountRole = 'owner' | 'admin' | 'member'

export interface SellerAccount {
  id: string
  sellerId: string
  name: string
  ownerProfileId: string
  role: SellerAccountRole
  isOwner: boolean
}

export interface SellerTrialStatus {
  status: 'not_started' | 'active' | 'expired'
  startedAt: string | null
  endsAt: string | null
  daysRemaining: number | null
}

interface RawSellerTrialStatus {
  status: SellerTrialStatus['status']
  started_at: string | null
  ends_at: string | null
  days_remaining: number | null
}

interface RawAccount {
  id: string
  seller_id: string
  name: string
  owner_profile_id: string
  seller_account_users: { role: SellerAccountRole }[] | null
}

function mapAccount(raw: RawAccount, userId: string): SellerAccount {
  const role = raw.seller_account_users?.[0]?.role ?? 'member'
  return {
    id: raw.id,
    sellerId: raw.seller_id,
    name: raw.name,
    ownerProfileId: raw.owner_profile_id,
    role,
    isOwner: raw.owner_profile_id === userId || role === 'owner',
  }
}

export function useSellerAccounts() {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['seller-accounts', userId],
    enabled: Boolean(userId) && Boolean(supabase),
    queryFn: async () => {
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }
      const { data, error } = await supabase
        .from('seller_accounts')
        .select('id, seller_id, name, owner_profile_id, seller_account_users(role)')
      if (error) {
        throw error
      }
      return ((data as RawAccount[] | null) ?? []).map((raw) => mapAccount(raw, userId))
    },
  })
}

export function useSellerTrialStatus(sellerAccountId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['seller-trial-status', userId, sellerAccountId],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    staleTime: 60_000,
    queryFn: async (): Promise<SellerTrialStatus> => {
      if (!userId) throw new Error('You must be signed in to view trial status.')
      if (!supabase) throw new Error('Supabase is not configured.')

      const { data, error } = await supabase.rpc('get_seller_account_trial_status', {
        p_account_id: sellerAccountId,
      })
      if (error) throw error

      const row = ((data as RawSellerTrialStatus[] | null) ?? [])[0]
      if (!row) throw new Error('Trial status was not returned for this seller account.')
      return {
        status: row.status,
        startedAt: row.started_at,
        endsAt: row.ends_at,
        daysRemaining: row.days_remaining,
      }
    },
  })
}

export function useCreateSellerAccount() {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (name: string) => {
      if (!supabase) {
        throw new Error('Supabase is not configured.')
      }
      if (!userId) {
        throw new Error('You must be signed in.')
      }
      const { data, error } = await supabase
        .from('seller_accounts')
        .insert({ owner_profile_id: userId, name: name.trim() })
        .select()
        .single()
      if (error) {
        throw error
      }
      return data
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['seller-accounts', userId] })
    },
  })
}