// Phase 10 subscription types and pure helpers. Pricing is always computed
// server-side (quote_subscription / create_subscription_payment); the values
// here mirror the server table for display only.

export const SHOP_MONTHLY_PRICE_MINOR = 25000
export const UNLISTED_SHOP_MONTHLY_PRICE_MINOR = 30000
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

export function shopMonthlyRateMinor(shopStatus: string): number {
  return shopStatus === 'unlisted' ? UNLISTED_SHOP_MONTHLY_PRICE_MINOR : SHOP_MONTHLY_PRICE_MINOR
}

export const SHOP_STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  published: 'Published',
  unlisted: 'Unlisted',
  temporarily_closed: 'Temporarily closed',
  suspended: 'Suspended',
  deleted: 'Deleted',
}

export function shopStatusLabel(status: string): string {
  return SHOP_STATUS_LABELS[status] ?? status
}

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
  lastPaidAt?: string | null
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
  last_paid_at?: string | null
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
    lastPaidAt: raw.last_paid_at ?? null,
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
  publishedCount: number
  unlistedCount: number
  unusedSlots: number
  selectedMonthlyMinor: number
}

interface RawQuote {
  shop_count: number
  arrangement: string
  discount_percent: number
  base_minor: number | string
  discount_minor: number | string
  total_minor: number | string
  published_count?: number | string | null
  unlisted_count?: number | string | null
  unused_slots?: number | string | null
  selected_monthly_minor?: number | string | null
}

export function mapQuote(raw: RawQuote): Quote {
  return {
    shopCount: raw.shop_count,
    arrangement: raw.arrangement,
    discountPercent: raw.discount_percent,
    baseMinor: Number(raw.base_minor),
    discountMinor: Number(raw.discount_minor),
    totalMinor: Number(raw.total_minor),
    publishedCount: Number(raw.published_count ?? 0),
    unlistedCount: Number(raw.unlisted_count ?? 0),
    unusedSlots: Number(raw.unused_slots ?? 0),
    selectedMonthlyMinor: Number(raw.selected_monthly_minor ?? 0),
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

// ---------------------------------------------------------------------------
// Phase 10 refinement: retention pricing, bundle tiers, scorecards, quotes
// and the seller notification feed. Server calculations stay authoritative;
// these helpers only mirror them for presentation and validation messages.
// ---------------------------------------------------------------------------

export const RETENTION_EXTRA_MONTH_PRICE_MINOR = 5000
export const RETENTION_MAX_MONTHS = 12

export function retentionChargeMinor(months: number): number | null {
  if (!Number.isInteger(months) || months < 1 || months > RETENTION_MAX_MONTHS) return null
  return (months - 1) * RETENTION_EXTRA_MONTH_PRICE_MINOR
}

export interface RetentionSelection {
  shopId: string
  months: number
}

export function retentionSelectionsFromRecord(
  record: Record<string, number>,
): RetentionSelection[] {
  return Object.entries(record)
    .map(([shopId, months]) => ({ shopId, months }))
    .sort((a, b) => a.shopId.localeCompare(b.shopId))
}

export function retentionTotalMinor(selections: RetentionSelection[]): number {
  return selections.reduce(
    (sum, selection) => sum + (retentionChargeMinor(selection.months) ?? 0),
    0,
  )
}

export const BUNDLE_MAX_CAPACITY = 500

export function bundleTierForCount(count: number): number | null {
  if (!Number.isInteger(count) || count < 1) return null
  const tier = Math.max(5, Math.ceil(count / 5) * 5)
  return tier <= BUNDLE_MAX_CAPACITY ? tier : null
}

export function bundleTierLabel(capacity: number): string {
  return `Tier ${capacity / 5} — ${capacity} shops`
}

const ACCEPTING_COVERAGE_STATES: CoverageState[] = ['trial', 'active', 'grace']
const ACCEPTING_SHOP_STATUSES = ['published', 'unlisted']

export function isShopAcceptingOrders(shop: BillingShop): boolean {
  return (
    ACCEPTING_SHOP_STATUSES.includes(shop.shopStatus) &&
    ACCEPTING_COVERAGE_STATES.includes(shop.coverageState)
  )
}

export function countShopsAcceptingOrders(shops: BillingShop[]): number {
  return shops.filter(isShopAcceptingOrders).length
}

export function unusedSlotsForCount(count: number): number | null {
  const tier = bundleTierForCount(count)
  return tier === null ? null : tier - count
}

// Display-only mirror of the server bundle base: each selected shop at its
// status rate plus KES 250/month for every unused tier slot.
export function estimateMonthlyBaseMinor(shops: BillingShop[]): number {
  const selectedMonthly = shops.reduce(
    (sum, shop) => sum + shopMonthlyRateMinor(shop.shopStatus),
    0,
  )
  const unused = unusedSlotsForCount(shops.length) ?? 0
  return selectedMonthly + unused * SHOP_MONTHLY_PRICE_MINOR
}

export function filterShopsByName(shops: BillingShop[], query: string): BillingShop[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return shops
  return shops.filter((shop) => shop.shopName.toLowerCase().includes(needle))
}

export interface PaginatedList<T> {
  pageItems: T[]
  currentPage: number
  pageCount: number
}

export function paginateList<T>(items: T[], page: number, pageSize: number): PaginatedList<T> {
  const safePageSize = Math.max(1, pageSize)
  const pageCount = Math.max(1, Math.ceil(items.length / safePageSize))
  const currentPage = Math.min(Math.max(1, page), pageCount)
  const start = (currentPage - 1) * safePageSize
  return {
    pageItems: items.slice(start, start + safePageSize),
    currentPage,
    pageCount,
  }
}

export interface NextRenewalInfo {
  date: string
  days: number
}

export function nextRenewalInfo(shops: BillingShop[], now: Date = new Date()): NextRenewalInfo | null {
  const upcoming = shops
    .map((shop) => shop.coverageEnd)
    .filter((value): value is string => Boolean(value))
    .map((value) => new Date(value))
    .filter((date) => !Number.isNaN(date.getTime()) && date.getTime() > now.getTime())
    .sort((a, b) => a.getTime() - b.getTime())
  const next = upcoming[0]
  if (!next) return null
  return {
    date: next.toISOString(),
    days: Math.ceil((next.getTime() - now.getTime()) / 86_400_000),
  }
}

export interface PurchaseQuote extends Quote {
  retentionMinor: number
}

interface RawPurchaseQuote extends RawQuote {
  retention_minor: number | string
}

export function mapPurchaseQuote(raw: RawPurchaseQuote): PurchaseQuote {
  return {
    ...mapQuote(raw),
    retentionMinor: Number(raw.retention_minor),
  }
}

export interface RetentionOverviewRow {
  shopId: string
  shopName: string
  durationMonths: number
  paymentStatus: string
  amountDueMinor: number
  dueDate: string
  periodEnd: string | null
}

interface RawRetentionOverview {
  shop_id: string
  shop_name: string
  duration_months: number
  payment_status: string
  amount_due_minor: number | string
  due_date: string
  period_end: string | null
}

export function mapRetentionOverview(raw: RawRetentionOverview): RetentionOverviewRow {
  return {
    shopId: raw.shop_id,
    shopName: raw.shop_name,
    durationMonths: raw.duration_months,
    paymentStatus: raw.payment_status,
    amountDueMinor: Number(raw.amount_due_minor),
    dueDate: raw.due_date,
    periodEnd: raw.period_end,
  }
}

export interface NotificationFeedItem {
  id: string
  kind: string
  title: string
  body: string
  linkPath: string | null
  shopId: string | null
  shopName: string | null
  orderId: string | null
  isRead: boolean
  isResolved: boolean
  resolvedAt: string | null
  createdAt: string
}

interface RawNotificationFeedItem {
  id: string
  kind: string
  title: string
  body: string
  link_path: string | null
  shop_id: string | null
  shop_name: string | null
  order_id: string | null
  is_read: boolean
  is_resolved: boolean
  resolved_at: string | null
  created_at: string
}

export function mapNotificationFeedItem(raw: RawNotificationFeedItem): NotificationFeedItem {
  return {
    id: raw.id,
    kind: raw.kind,
    title: raw.title,
    body: raw.body,
    linkPath: raw.link_path,
    shopId: raw.shop_id,
    shopName: raw.shop_name,
    orderId: raw.order_id,
    isRead: raw.is_read,
    isResolved: raw.is_resolved,
    resolvedAt: raw.resolved_at,
    createdAt: raw.created_at,
  }
}

export type PurchaseFlowMode = 'purchase' | 'renewal' | 'upgrade'

export interface PurchaseConfigLike {
  mode: PurchaseFlowMode
  arrangement: 'individual' | 'bundle'
  shopIds: string[]
  bundleId: string | null
  months: number
  bundleMemberShopIds?: string[]
  bundleMemberCount?: number
}

export function purchaseConfigError(config: PurchaseConfigLike): string | null {
  const count = config.shopIds.length
  if (count === 0) return 'Select at least one shop.'
  if (config.mode === 'purchase') {
    if (config.arrangement === 'individual') {
      if (count !== 1) return 'An individual subscription covers exactly one shop.'
      return null
    }
    const tier = bundleTierForCount(count)
    if (tier === null) return 'A bundle can cover at most 500 shops.'
    return null
  }
  if (config.mode === 'renewal') {
    if (config.bundleId && config.bundleMemberShopIds) {
      const members = new Set(config.bundleMemberShopIds)
      const exact =
        count === members.size && config.shopIds.every((shopId) => members.has(shopId))
      if (!exact) return 'A bundle renewal must cover exactly the shops currently in the bundle.'
      return null
    }
    if (count !== 1) return 'An individual renewal covers exactly one shop.'
    return null
  }
  const total = (config.bundleMemberCount ?? 0) + count
  if (bundleTierForCount(total) === null) return 'A bundle can cover at most 500 shops.'
  return null
}
