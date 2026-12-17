import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/auth-context'
import {
  isFinalAttemptStatus,
  mapBillingShop,
  mapBundle,
  mapNotification,
  mapPaymentAttempt,
  mapPurchaseQuote,
  mapQuote,
  mapRetentionOverview,
  mapSnapshotJob,
  type BillingPeriodMonths,
  type PaymentKind,
  type RetentionSelection,
} from './billing'

export const PAYMENT_POLL_INTERVAL_MS = 4000
// Foreground polling window: keep checking automatically for a short period,
// then stop rapid polling and let the user refresh/check status manually.
// Backend reconciliation continues regardless of browser state.
export const PAYMENT_POLL_WINDOW_MS = 150_000

function requireSupabase() {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function billingKeys(userId: string) {
  return {
    shops: (accountId: string) => ['billing-shops', userId, accountId] as const,
    bundles: (accountId: string) => ['subscription-bundles', userId, accountId] as const,
    attempts: (accountId: string) => ['payment-attempts', userId, accountId] as const,
    attempt: (attemptId: string) => ['payment-attempt', userId, attemptId] as const,
    notifications: (accountId: string) => ['seller-notifications', userId, accountId] as const,
    snapshots: (accountId: string) => ['snapshot-jobs', userId, accountId] as const,
  }
}

export function useBillingShops(sellerAccountId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['billing-shops', userId, sellerAccountId],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    queryFn: async () => {
      const client = requireSupabase()
      const { data, error } = await client.rpc('get_billing_shops', {
        p_account_id: sellerAccountId,
      })
      if (error) throw error
      return ((data as Parameters<typeof mapBillingShop>[0][] | null) ?? []).map(mapBillingShop)
    },
  })
}

export function useSubscriptionBundles(sellerAccountId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['subscription-bundles', userId, sellerAccountId],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    queryFn: async () => {
      const client = requireSupabase()
      const { data, error } = await client
        .from('subscription_bundles')
        .select('id, capacity, billing_period_months, status, period_start, period_end, grace_end, cancel_at_period_end, scheduled_capacity')
        .eq('seller_account_id', sellerAccountId)
        .order('period_end', { ascending: false })
      if (error) throw error
      return ((data as Parameters<typeof mapBundle>[0][] | null) ?? []).map(mapBundle)
    },
  })
}

const ATTEMPT_COLUMNS =
  'id, kind, arrangement, amount_minor, currency, status, provider_receipt_number, failure_reason, created_at, succeeded_at'

export function usePaymentAttempts(sellerAccountId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['payment-attempts', userId, sellerAccountId],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    queryFn: async () => {
      const client = requireSupabase()
      const { data, error } = await client
        .from('payment_attempts')
        .select(ATTEMPT_COLUMNS)
        .eq('seller_account_id', sellerAccountId)
        .order('created_at', { ascending: false })
        .limit(20)
      if (error) throw error
      return ((data as Parameters<typeof mapPaymentAttempt>[0][] | null) ?? []).map(mapPaymentAttempt)
    },
  })
}

export function usePaymentAttempt(attemptId: string | null) {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const [pollingStartedAt, setPollingStartedAt] = useState<number | null>(null)

  // Reset polling window when the watched attempt changes.
  const [trackedAttemptId, setTrackedAttemptId] = useState<string | null>(attemptId)
  if (attemptId !== trackedAttemptId) {
    setTrackedAttemptId(attemptId)
    setPollingStartedAt(attemptId ? Date.now() : null)
  }

  const query = useQuery({
    queryKey: ['payment-attempt', userId, attemptId ?? ''],
    enabled: Boolean(userId) && Boolean(attemptId) && Boolean(supabase),
    refetchInterval: (query) => {
      const attempt = query.state.data
      if (!attempt || isFinalAttemptStatus(attempt.status)) return false
      if (pollingStartedAt && Date.now() - pollingStartedAt >= PAYMENT_POLL_WINDOW_MS) return false
      return PAYMENT_POLL_INTERVAL_MS
    },
    queryFn: async () => {
      const client = requireSupabase()
      const { data, error } = await client
        .from('payment_attempts')
        .select(ATTEMPT_COLUMNS)
        .eq('id', attemptId as string)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      return mapPaymentAttempt(data as Parameters<typeof mapPaymentAttempt>[0])
    },
  })

  const attempt = query.data
  const pollWindowElapsed = Boolean(
    attemptId &&
      pollingStartedAt &&
      Date.now() - pollingStartedAt >= PAYMENT_POLL_WINDOW_MS &&
      attempt &&
      !isFinalAttemptStatus(attempt.status),
  )

  return { ...query, pollWindowElapsed }
}

export function useSellerNotifications(sellerAccountId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['seller-notifications', userId, sellerAccountId],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    queryFn: async () => {
      const client = requireSupabase()
      const { data, error } = await client
        .from('seller_notifications')
        .select('id, kind, title, body, link_path, is_read, created_at')
        .eq('seller_account_id', sellerAccountId)
        .order('created_at', { ascending: false })
        .limit(20)
      if (error) throw error
      return ((data as Parameters<typeof mapNotification>[0][] | null) ?? []).map(mapNotification)
    },
  })
}

export function useMarkNotificationRead(sellerAccountId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const queryClient = useQueryClient()
  const keys = billingKeys(userId)

  return useMutation({
    mutationFn: async (notificationId: string) => {
      const client = requireSupabase()
      const { error } = await client.rpc('mark_notification_read', {
        p_notification_id: notificationId,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.notifications(sellerAccountId) })
    },
  })
}

export function useSnapshotJobs(sellerAccountId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['snapshot-jobs', userId, sellerAccountId],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    queryFn: async () => {
      const client = requireSupabase()
      const { data, error } = await client
        .from('snapshot_jobs')
        .select('id, shop_id, frequency, period_start, period_end, status, artifact_storage_path, delivered_at, created_at')
        .eq('seller_account_id', sellerAccountId)
        .order('created_at', { ascending: false })
        .limit(24)
      if (error) throw error
      return ((data as Parameters<typeof mapSnapshotJob>[0][] | null) ?? []).map(mapSnapshotJob)
    },
  })
}

export interface QuoteInput {
  shopIds: string[]
  months: BillingPeriodMonths
  bundleCapacity: number | null
}

export function useSubscriptionQuote(input: QuoteInput | null) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: [
      'subscription-quote',
      userId,
      input?.shopIds.join(',') ?? '',
      input?.months ?? 0,
      input?.bundleCapacity ?? 0,
    ],
    enabled: Boolean(userId) && Boolean(supabase) && Boolean(input) && (input?.shopIds.length ?? 0) > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const client = requireSupabase()
      const { data, error } = await client.rpc('quote_subscription', {
        p_shop_ids: input?.shopIds ?? [],
        p_billing_period_months: input?.months ?? 1,
        p_bundle_capacity: input?.bundleCapacity ?? null,
      })
      if (error) throw error
      const row = ((data as Parameters<typeof mapQuote>[0][] | null) ?? [])[0]
      return row ? mapQuote(row) : null
    },
  })
}

export interface PurchaseQuoteInput {
  shopIds: string[]
  months: BillingPeriodMonths
  bundleCapacity: number | null
  retentionSelections: RetentionSelection[]
}

function retentionSelectionsKey(selections: RetentionSelection[]): string {
  return selections.map((selection) => selection.shopId + ':' + selection.months).join(',')
}

export function usePurchaseQuote(input: PurchaseQuoteInput | null) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: [
      'purchase-quote',
      userId,
      input?.shopIds.join(',') ?? '',
      input?.months ?? 0,
      input?.bundleCapacity ?? 0,
      input ? retentionSelectionsKey(input.retentionSelections) : '',
    ],
    enabled: Boolean(userId) && Boolean(supabase) && Boolean(input) && (input?.shopIds.length ?? 0) > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const client = requireSupabase()
      const { data, error } = await client.rpc('quote_purchase', {
        p_shop_ids: input?.shopIds ?? [],
        p_billing_period_months: input?.months ?? 1,
        p_bundle_capacity: input?.bundleCapacity ?? null,
        p_retention_selections: (input?.retentionSelections ?? []).map((selection) => ({
          shop_id: selection.shopId,
          months: selection.months,
        })),
      })
      if (error) throw error
      const row = ((data as Parameters<typeof mapPurchaseQuote>[0][] | null) ?? [])[0]
      return row ? mapPurchaseQuote(row) : null
    },
  })
}

export function useRetentionOverview(sellerAccountId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['retention-overview', userId, sellerAccountId],
    enabled: Boolean(userId) && Boolean(sellerAccountId) && Boolean(supabase),
    queryFn: async () => {
      const client = requireSupabase()
      const { data, error } = await client.rpc('get_retention_overview', {
        p_account_id: sellerAccountId,
      })
      if (error) throw error
      return ((data as Parameters<typeof mapRetentionOverview>[0][] | null) ?? []).map(mapRetentionOverview)
    },
  })
}

export interface CreatePaymentInput {
  kind: PaymentKind
  shopIds: string[]
  months: BillingPeriodMonths
  phoneNumber: string
  bundleId: string | null
  bundleCapacity: number | null
  retentionSelections?: RetentionSelection[]
}

export function useCreateSubscriptionPayment() {
  return useMutation({
    mutationFn: async (input: CreatePaymentInput) => {
      const client = requireSupabase()
      const { data, error } = await client.rpc('create_subscription_payment', {
        p_kind: input.kind,
        p_shop_ids: input.shopIds,
        p_billing_period_months: input.months,
        p_phone_number: input.phoneNumber,
        p_bundle_id: input.bundleId,
        p_bundle_capacity: input.bundleCapacity,
        p_retention_selections:
          input.retentionSelections && input.retentionSelections.length > 0
            ? input.retentionSelections.map((selection) => ({
                shop_id: selection.shopId,
                months: selection.months,
              }))
            : null,
      })
      if (error) throw error
      const row = ((data as Array<{ attempt_id: string }> | null) ?? [])[0]
      if (!row) throw new Error('The payment attempt was not created.')
      return row.attempt_id
    },
  })
}

interface FunctionInvokeResult {
  status?: string
  message?: string
  url?: string
  error?: string
}

async function invokeFunction(name: string, body: Record<string, unknown>): Promise<FunctionInvokeResult> {
  const client = requireSupabase()
  const { data, error } = await client.functions.invoke<FunctionInvokeResult>(name, { body })
  if (error) {
    // supabase-js wraps non-2xx bodies; surface the function's own message.
    const context = (error as unknown as { context?: Response }).context
    if (context && typeof context.clone === 'function') {
      try {
        const parsed = (await context.clone().json()) as FunctionInvokeResult
        if (parsed?.error) throw new Error(parsed.error)
      } catch {
        // fall through to the generic message
      }
    }
    throw new Error(error.message || 'The billing service could not be reached.')
  }
  return (data as FunctionInvokeResult | null) ?? {}
}

export function useInitiateStkPush() {
  return useMutation({
    mutationFn: async (attemptId: string) =>
      invokeFunction('mpesa-stk-push', { payment_attempt_id: attemptId }),
  })
}

export function useSnapshotDownloadUrl() {
  return useMutation({
    mutationFn: async (jobId: string) =>
      invokeFunction('sales-snapshots', { action: 'download-url', job_id: jobId }),
  })
}

function usePlanMutation<TInput>(run: (client: NonNullable<typeof supabase>, input: TInput) => Promise<void>) {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: TInput) => {
      await run(requireSupabase(), input)
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['billing-shops', userId] }),
        queryClient.invalidateQueries({ queryKey: ['subscription-bundles', userId] }),
        queryClient.invalidateQueries({ queryKey: ['seller-trial-status', userId] }),
        queryClient.invalidateQueries({ queryKey: ['seller-notifications', userId] }),
      ])
    },
  })
}

export function useSetShopCancelAtPeriodEnd() {
  return usePlanMutation(async (client, input: { shopId: string; cancel: boolean }) => {
    const { error } = await client.rpc('set_shop_cancel_at_period_end', {
      p_shop_id: input.shopId,
      p_cancel: input.cancel,
    })
    if (error) throw error
  })
}

export function useSetBundleCancelAtPeriodEnd() {
  return usePlanMutation(async (client, input: { bundleId: string; cancel: boolean }) => {
    const { error } = await client.rpc('set_bundle_cancel_at_period_end', {
      p_bundle_id: input.bundleId,
      p_cancel: input.cancel,
    })
    if (error) throw error
  })
}

export function useScheduleBundleDowngrade() {
  return usePlanMutation(async (client, input: { bundleId: string; newCapacity: number }) => {
    const { error } = await client.rpc('schedule_bundle_downgrade', {
      p_bundle_id: input.bundleId,
      p_new_capacity: input.newCapacity,
    })
    if (error) throw error
  })
}

export function useRemoveShopFromBundle() {
  return usePlanMutation(async (client, shopId: string) => {
    const { error } = await client.rpc('remove_shop_from_bundle', { p_shop_id: shopId })
    if (error) throw error
  })
}

export function useSetRetentionCancelAtPeriodEnd() {
  return usePlanMutation(async (client, input: { shopId: string; cancel: boolean }) => {
    const { error } = await client.rpc('set_retention_cancel_at_period_end', {
      p_shop_id: input.shopId,
      p_cancel: input.cancel,
    })
    if (error) throw error
  })
}


