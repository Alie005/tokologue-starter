// Phase 10 subscription types and pure helpers. Pricing is always computed
// server-side (quote_subscription / create_subscription_payment); the values
// here mirror the server table for display only.

export const SHOP_MONTHLY_PRICE_MINOR = 25000
export const BILLING_PERIODS = [1, 6, 12] as const
export type BillingPeriodMonths = (typeof BILLING_PERIODS)[number]

export function discountPercentForPeriod(months: number): number {
  if (months === 6) return 15
  if (months === 12) return 25
  return 0
}

export type CoverageState =
  | 'trial'
  | 'active'
  | 'grace'
  | 'pending'
  | 'expired'
  | 'none'

export const COVERAGE_STATE_LABELS: Record<CoverageState, string> = {
  trial: 'Free trial',
  active: 'Active',
  grace: 'Grace period',
  pending: 'Starts later',
  expired: 'Expired',
  none: 'No plan',
}

export type PaymentKind =
  | 'purchase'
  | 'renewal'
  | 'upgrade'
  | 'retention_purchase'
  | 'retention_renewal'

export type PaymentAttemptStatus =
  | 'created'
  | 'pending'
  | 'initiated'
  | 'succeeded'
  | 'failed'
  | 'abandoned'

export interface BillingShop {
  shopId: string
  shopName: string
  slug: string
  shopStatus: string
  coverageState: CoverageState
  coverageSource: string
  coverageStart: string | null
  coverageEnd: string | null
  graceEnd: string | null
  arrangement: 'individual' | 'bundle' | null
  bundleId: string | null
  bundleCapacity: number | null
  cancelAtPeriodEnd: boolean
  billingPeriodMonths: number | null
  isTrialShop: boolean
  trialEndsAt: string | null
  retentionStatus: string | null
  retentionPeriodEnd: string | null
}

interface RawBillingShop {
  shop_id: string
  shop_name: string
  slug: string
  shop_status: string
  coverage_state: string
  coverage_source: string
  coverage_start: string | null
  coverage_end: string | null
  grace_end: string | null
  arrangement: string | null
  bundle_id: string | null
  bundle_capacity: number | null
  cancel_at_period_end: boolean | null
  billing_period_months: number | null
  is_trial_shop: boolean | null
  trial_ends_at: string | null
  retention_status: string | null
  retention_period_end: string | null
}

export function mapBillingShop(raw: RawBillingShop): BillingShop {
  const state = raw.coverage_state as CoverageState
  return {
    shopId: raw.shop_id,
    shopName: raw.shop_name,
    slug: raw.slug,
    shopStatus: raw.shop_status,
    coverageState: COVERAGE_STATE_LABELS[state] ? state : 'none',
    coverageSource: raw.coverage_source,
    coverageStart: raw.coverage_start,
    coverageEnd: raw.coverage_end,
    graceEnd: raw.grace_end,
    arrangement: raw.arrangement === 'bundle' || raw.arrangement === 'individual' ? raw.arrangement : null,
    bundleId: raw.bundle_id,
    bundleCapacity: raw.bundle_capacity,
    cancelAtPeriodEnd: Boolean(raw.cancel_at_period_end),
    billingPeriodMonths: raw.billing_period_months,
    isTrialShop: Boolean(raw.is_trial_shop),
    trialEndsAt: raw.trial_ends_at,
    retentionStatus: raw.retention_status,
    retentionPeriodEnd: raw.retention_period_end,
  }
}

export interface SubscriptionBundle {
  id: string
  capacity: number
  billingPeriodMonths: number
  status: string
  periodStart: string
  periodEnd: string
  graceEnd: string
  cancelAtPeriodEnd: boolean
  scheduledCapacity: number | null
}

interface RawBundle {
  id: string
  capacity: number
  billing_period_months: number
  status: string
  period_start: string
  period_end: string
  grace_end: string
  cancel_at_period_end: boolean
  scheduled_capacity: number | null
}

export function mapBundle(raw: RawBundle): SubscriptionBundle {
  return {
    id: raw.id,
    capacity: raw.capacity,
    billingPeriodMonths: raw.billing_period_months,
    status: raw.status,
    periodStart: raw.period_start,
    periodEnd: raw.period_end,
    graceEnd: raw.grace_end,
    cancelAtPeriodEnd: raw.cancel_at_period_end,
    scheduledCapacity: raw.scheduled_capacity,
  }
}

export interface PaymentAttempt {
  id: string
  kind: PaymentKind
  arrangement: string
  amountMinor: number
  currency: string
  status: PaymentAttemptStatus
  providerReceiptNumber: string | null
  failureReason: string | null
  createdAt: string
  succeededAt: string | null
}

interface RawPaymentAttempt {
  id: string
  kind: string
  arrangement: string
  amount_minor: number
  currency: string
  status: string
  provider_receipt_number: string | null
  failure_reason: string | null
  created_at: string
  succeeded_at: string | null
}

export function mapPaymentAttempt(raw: RawPaymentAttempt): PaymentAttempt {
  return {
    id: raw.id,
    kind: raw.kind as PaymentKind,
    arrangement: raw.arrangement,
    amountMinor: Number(raw.amount_minor),
    currency: raw.currency,
    status: raw.status as PaymentAttemptStatus,
    providerReceiptNumber: raw.provider_receipt_number,
    failureReason: raw.failure_reason,
    createdAt: raw.created_at,
    succeededAt: raw.succeeded_at,
  }
}

export interface SellerNotification {
  id: string
  kind: string
  title: string
  body: string
  linkPath: string | null
  isRead: boolean
  createdAt: string
}

interface RawNotification {
  id: string
  kind: string
  title: string
  body: string
  link_path: string | null
  is_read: boolean
  created_at: string
}

export function mapNotification(raw: RawNotification): SellerNotification {
  return {
    id: raw.id,
    kind: raw.kind,
    title: raw.title,
    body: raw.body,
    linkPath: raw.link_path,
    isRead: raw.is_read,
    createdAt: raw.created_at,
  }
}

export interface SnapshotJob {
  id: string
  shopId: string
  frequency: string
  periodStart: string
  periodEnd: string
  status: string
  hasArtifact: boolean
  deliveredAt: string | null
  createdAt: string
}

interface RawSnapshotJob {
  id: string
  shop_id: string
  frequency: string
  period_start: string
  period_end: string
  status: string
  artifact_storage_path: string | null
  delivered_at: string | null
  created_at: string
}

export function mapSnapshotJob(raw: RawSnapshotJob): SnapshotJob {
  return {
    id: raw.id,
    shopId: raw.shop_id,
    frequency: raw.frequency,
    periodStart: raw.period_start,
    periodEnd: raw.period_end,
    status: raw.status,
    hasArtifact: Boolean(raw.artifact_storage_path),
    deliveredAt: raw.delivered_at,
    createdAt: raw.created_at,
  }
}

export interface Quote {
  shopCount: number
  arrangement: string
  discountPercent: number
  baseMinor: number
  discountMinor: number
  totalMinor: number
}

interface RawQuote {
  shop_count: number
  arrangement: string
  discount_percent: number
  base_minor: number | string
  discount_minor: number | string
  total_minor: number | string
}

export function mapQuote(raw: RawQuote): Quote {
  return {
    shopCount: raw.shop_count,
    arrangement: raw.arrangement,
    discountPercent: raw.discount_percent,
    baseMinor: Number(raw.base_minor),
    discountMinor: Number(raw.discount_minor),
    totalMinor: Number(raw.total_minor),
  }
}

export function formatBillingDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function isFinalAttemptStatus(status: string): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'abandoned'
}
