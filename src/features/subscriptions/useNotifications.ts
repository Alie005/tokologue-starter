import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/auth-context'
import { mapNotificationFeedItem } from './billing'

export function useNotificationFeed(sellerAccountId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['seller-notification-feed', userId, sellerAccountId],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    refetchInterval: 60_000,
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.rpc('get_seller_notification_feed', {
        p_account_id: sellerAccountId,
        p_limit: 100,
      })
      if (error) throw error
      return ((data as Parameters<typeof mapNotificationFeedItem>[0][] | null) ?? []).map(
        mapNotificationFeedItem,
      )
    },
  })
}
