import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CreditCard, Download, RefreshCw } from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { useToast } from '../../components/feedback/toast-context'
import { formatKes } from '../products/money'
import { useSellerAccounts, useSellerTrialStatus } from '../shops/useSellerAccounts'
import {
  BILLING_PERIODS,
  COVERAGE_STATE_LABELS,
  discountPercentForPeriod,
  formatBillingDate,
  type BillingPeriodMonths,
  type PaymentKind,
} from './billing'
import {
  useBillingShops,
  useCreateSubscriptionPayment,
  useInitiateStkPush,
  useMarkNotificationRead,
  usePaymentAttempt,
  usePaymentAttempts,
  useRemoveShopFromBundle,
  useScheduleBundleDowngrade,
  useSellerNotifications,
  useSetBundleCancelAtPeriodEnd,
  useSetShopCancelAtPeriodEnd,
  useSetRetentionCancelAtPeriodEnd,
  useSnapshotDownloadUrl,
  useSnapshotJobs,
  useSubscriptionBundles,
  useSubscriptionQuote,
} from './useSubscriptions'

type FlowMode = 'purchase' | 'renewal' | 'upgrade' | 'retention_purchase' | 'retention_renewal'

const MODE_LABELS: Record<FlowMode, string> = {
  purchase: 'New plan',
  renewal: 'Renew plan',
  upgrade: 'Add shops to a bundle',
  retention_purchase: 'Extended retention',
  retention_renewal: 'Renew extended retention',
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function BillingPage() {
  const toast = useToast()
  const { data: sellerAccounts = [] } = useSellerAccounts()
  const account = sellerAccounts[0] ?? null
  const accountId = account?.id ?? ''

  const billingShops = useBillingShops(accountId)
  const bundles = useSubscriptionBundles(accountId)
  const attempts = usePaymentAttempts(accountId)
  const notifications = useSellerNotifications(accountId)
  const snapshots = useSnapshotJobs(accountId)
  const trial = useSellerTrialStatus(accountId)

  const [mode, setMode] = useState<FlowMode>('purchase')
  const [selectedShopIds, setSelectedShopIds] = useState<string[]>([])
  const [bundleId, setBundleId] = useState('')
  const [months, setMonths] = useState<BillingPeriodMonths>(1)
  const [phone, setPhone] = useState('')
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null)
  const [flowError, setFlowError] = useState<string | null>(null)
  const [flowMessage, setFlowMessage] = useState<string | null>(null)
  const [downgradeCapacities, setDowngradeCapacities] = useState<Record<string, number>>({})

  const createPayment = useCreateSubscriptionPayment()
  const initiateStkPush = useInitiateStkPush()
  const activeAttempt = usePaymentAttempt(activeAttemptId)
  const markRead = useMarkNotificationRead(accountId)
  const downloadSnapshot = useSnapshotDownloadUrl()
  const setShopCancel = useSetShopCancelAtPeriodEnd()
  const setBundleCancel = useSetBundleCancelAtPeriodEnd()
  const scheduleDowngrade = useScheduleBundleDowngrade()
  const removeShop = useRemoveShopFromBundle()
  const setRetentionCancel = useSetRetentionCancelAtPeriodEnd()

  const shops = billingShops.data ?? []
  const bundleList = bundles.data ?? []

  const derivedBundleId = useMemo(() => {
    if (bundleId) return bundleId
    return bundleList.find((bundle) => bundle.status === 'active' || bundle.status === 'grace')?.id ?? ''
  }, [bundleId, bundleList])

  const quoteInput = useMemo(() => {
    if (selectedShopIds.length === 0) return null
    if (mode === 'purchase') {
      return {
        shopIds: selectedShopIds,
        months,
        bundleCapacity: selectedShopIds.length > 1 ? selectedShopIds.length : null,
      }
    }
    if (mode === 'renewal' && derivedBundleId && shops.some((shop) => shop.bundleId === derivedBundleId)) {
      return { shopIds: selectedShopIds, months, bundleCapacity: null }
    }
    if (mode === 'retention_purchase' || mode === 'retention_renewal') {
      // Retention uses the same per-shop monthly price table.
      return { shopIds: selectedShopIds, months, bundleCapacity: null }
    }
    return null
  }, [mode, selectedShopIds, months, derivedBundleId, shops])

  const quote = useSubscriptionQuote(mode === 'upgrade' ? null : quoteInput)

  useEffect(() => {
    const status = activeAttempt.data?.status
    if (status === 'succeeded') {
      toast.success('Payment confirmed. Your plan coverage has been updated.')
      setActiveAttemptId(null)
      setSelectedShopIds([])
    } else if (status === 'failed' || status === 'abandoned') {
      setFlowError('That payment was not completed. Your plan coverage has not changed — you can try again.')
      setActiveAttemptId(null)
    }
    // toast is stable for this effect’s purpose
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAttempt.data?.status])

  async function startPayment() {
    setFlowError(null)
    setFlowMessage(null)
    if (!accountId) return
    if (selectedShopIds.length === 0) {
      setFlowError('Select at least one shop.')
      return
    }
    const needsBundle = mode === 'renewal' || mode === 'upgrade'
    const isBundleRenewal =
      mode === 'renewal' && shops.some((shop) => shop.bundleId === derivedBundleId) && Boolean(derivedBundleId)
    if ((mode === 'upgrade' || isBundleRenewal) && !derivedBundleId) {
      setFlowError('Choose a bundle first.')
      return
    }
    if (needsBundle && mode === 'renewal' && !isBundleRenewal && selectedShopIds.length > 1) {
      setFlowError('Renew shops in a bundle together, or renew individual shops one at a time.')
      return
    }

    try {
      const attemptId = await createPayment.mutateAsync({
        kind: mode as PaymentKind,
        shopIds: selectedShopIds,
        months,
        phoneNumber: phone,
        bundleId: mode === 'upgrade' || isBundleRenewal ? derivedBundleId : null,
        bundleCapacity:
          mode === 'purchase' && selectedShopIds.length > 1 ? selectedShopIds.length : null,
      })
      setActiveAttemptId(attemptId)
      setFlowMessage('Payment prompt sent… check your phone for the M-Pesa STK Push.')
      const result = await initiateStkPush.mutateAsync(attemptId)
      if (result?.message) {
        setFlowMessage(result.message)
      }
    } catch (error) {
      setFlowError(errorMessage(error, 'Could not start the payment.'))
    }
  }

  function toggleShop(shopId: string) {
    setSelectedShopIds((current) =>
      current.includes(shopId) ? current.filter((id) => id !== shopId) : [...current, shopId],
    )
  }

  async function runAction(action: () => Promise<unknown>, success: string) {
    try {
      await action()
      toast.success(success)
    } catch (error) {
      toast.error(errorMessage(error, 'That change could not be saved.'))
    }
  }

  async function download(jobId: string) {
    try {
      const result = await downloadSnapshot.mutateAsync(jobId)
      if (result?.url) {
        window.open(result.url, '_blank', 'noopener,noreferrer')
      } else {
        toast.error('A download link could not be created.')
      }
    } catch (error) {
      toast.error(errorMessage(error, 'A download link could not be created.'))
    }
  }

  const coveredCount = shops.filter((shop) =>
    ['trial', 'active', 'grace'].includes(shop.coverageState),
  ).length
  const nextRenewal = shops
    .map((shop) => shop.coverageEnd)
    .filter((value): value is string => Boolean(value))
    .sort()[0] ?? null
  const unread = (notifications.data ?? []).filter((item) => !item.isRead).length

  const bundleGroups = useMemo(() => {
    const groups = new Map<string, typeof shops>()
    for (const shop of shops) {
      if (!shop.bundleId) continue
      const list = groups.get(shop.bundleId) ?? []
      list.push(shop)
      groups.set(shop.bundleId, list)
    }
    return [...groups.entries()]
  }, [shops])

  const individualShops = shops.filter((shop) => !shop.bundleId)

  if (!account && !billingShops.isLoading) {
    return (
      <div className="max-w-3xl">
        <PageHeader title="Billing" description="Plans, payments and sales records for your shops." />
        <EmptyState title="No seller account yet" description="Create your seller account to manage billing." />
      </div>
    )
  }

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Billing"
        description="Shop plans are KES 250 per shop per month, paid by M-Pesa. Longer periods save 15% (6 months) or 25% (12 months). Your first published shop also has a one-time free trial."
        actions={
          <Link
            to="/workspace/sales"
            className="inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
          >
            View sales records
          </Link>
        }
      />

      {billingShops.isError ? (
        <ErrorState
          title="Billing could not be loaded"
          message="Your plan details could not be loaded right now."
          onRetry={() => void billingShops.refetch()}
        />
      ) : null}

      {/* Overview */}
      <section aria-label="Plan overview" className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Shops accepting orders</p>
          <p className="mt-2 text-2xl font-semibold text-ink">
            {billingShops.isLoading ? '…' : `${coveredCount} of ${shops.length}`}
          </p>
          <p className="mt-1 text-sm text-muted">Covered by trial or a paid plan right now.</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Next renewal</p>
          <p className="mt-2 text-2xl font-semibold text-ink">{formatBillingDate(nextRenewal)}</p>
          <p className="mt-1 text-sm text-muted">Earliest current plan end date.</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Free trial</p>
          <p className="mt-2 text-2xl font-semibold text-ink">
            {trial.data?.status === 'active'
              ? `${trial.data.daysRemaining ?? 0} days left`
              : trial.data?.status === 'expired'
                ? 'Ended'
                : 'Not started'}
          </p>
          <p className="mt-1 text-sm text-muted">
            28 days for your first published shop, starting at publication.
          </p>
        </div>
      </section>

      {/* Notifications */}
      <section aria-label="Notifications" className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6">
        <h2 className="text-base font-semibold text-ink">
          Notifications{unread > 0 ? ` (${unread} unread)` : ''}
        </h2>
        {(notifications.data ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-muted">No notifications yet. Payment and plan updates will appear here.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {(notifications.data ?? []).map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className={`text-sm font-semibold ${item.isRead ? 'text-muted' : 'text-ink'}`}>
                    {item.title}
                    {!item.isRead ? <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand-dark">NEW</span> : null}
                  </p>
                  <p className="mt-0.5 text-sm leading-6 text-muted">{item.body}</p>
                  <p className="mt-1 text-xs text-muted">{formatBillingDate(item.createdAt)}</p>
                </div>
                {!item.isRead ? (
                  <Button
                    variant="secondary"
                    onClick={() => void runAction(() => markRead.mutateAsync(item.id), 'Marked as read.')}
                  >
                    Mark read
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Bundles */}
      {bundleGroups.map(([bundleIdValue, members]) => {
        const bundle = bundleList.find((candidate) => candidate.id === bundleIdValue)
        const capacity = bundle?.capacity ?? members[0]?.bundleCapacity ?? members.length
        const downgradeOptions: number[] = []
        for (let value = capacity - 5; value >= 5; value -= 5) downgradeOptions.push(value)
        const selectedDowngrade = downgradeCapacities[bundleIdValue] ?? downgradeOptions[0] ?? capacity
        return (
          <section
            key={bundleIdValue}
            aria-label={`Bundle: ${members.map((member) => member.shopName).join(', ')}`}
            className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Bundle plan · {members.length} of {capacity} shops
                </h2>
                <p className="mt-0.5 text-sm text-muted">
                  {bundle
                    ? `Runs until ${formatBillingDate(bundle.periodEnd)}${bundle.scheduledCapacity ? ` · capacity drops to ${bundle.scheduledCapacity} at period end` : ''}`
                    : 'Bundle details unavailable.'}
                </p>
              </div>
              <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-bold text-brand-dark">
                {bundle ? bundle.status.toUpperCase() : 'BUNDLE'}
              </span>
            </div>

            <ul className="mt-4 space-y-2">
              {members.map((shop) => (
                <li key={shop.shopId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas px-4 py-3">
                  <span className="text-sm font-medium text-ink">
                    {shop.shopName}{' '}
                    <span className="text-muted">
                      · {COVERAGE_STATE_LABELS[shop.coverageState]} · ends {formatBillingDate(shop.coverageEnd)}
                    </span>
                  </span>
                  <Button
                    variant="tertiary"
                    onClick={() =>
                      void runAction(
                        () => removeShop.mutateAsync(shop.shopId),
                        `${shop.shopName} was removed from the bundle. Its paid coverage ended now.`,
                      )
                    }
                  >
                    Remove from bundle
                  </Button>
                </li>
              ))}
            </ul>

            {bundle ? (
              <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
                <Button
                  variant="secondary"
                  onClick={() =>
                    void runAction(
                      () => setBundleCancel.mutateAsync({ bundleId: bundle.id, cancel: !bundle.cancelAtPeriodEnd }),
                      bundle.cancelAtPeriodEnd ? 'Bundle will renew at period end.' : 'Bundle will not renew automatically at period end.',
                    )
                  }
                >
                  {bundle.cancelAtPeriodEnd ? 'Keep bundle at renewal' : 'Cancel at period end'}
                </Button>
                {downgradeOptions.length > 0 ? (
                  <>
                    <label className="text-sm text-muted">
                      Lower capacity next period
                      <select
                        aria-label="New bundle capacity"
                        className="ml-2 rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
                        value={selectedDowngrade}
                        onChange={(event) =>
                          setDowngradeCapacities((current) => ({
                            ...current,
                            [bundle.id]: Number(event.target.value),
                          }))
                        }
                      >
                        {downgradeOptions.map((value) => (
                          <option key={value} value={value}>
                            {value} shops
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        void runAction(
                          () => scheduleDowngrade.mutateAsync({ bundleId: bundle.id, newCapacity: selectedDowngrade }),
                          'The lower capacity will apply at the end of the paid period.',
                        )
                      }
                    >
                      Schedule downgrade
                    </Button>
                  </>
                ) : null}
              </div>
            ) : null}
          </section>
        )
      })}

      {/* Individual shops */}
      <section aria-label="Shop plans" className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6">
        <h2 className="text-base font-semibold text-ink">Shop plans</h2>
        {billingShops.isLoading ? (
          <p className="mt-3 text-sm text-muted">Loading your shops…</p>
        ) : individualShops.length === 0 && bundleGroups.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No shops yet. Create a shop, then add a plan here when you publish it.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {individualShops.map((shop) => (
              <li key={shop.shopId} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{shop.shopName}</p>
                  <p className="mt-0.5 text-sm text-muted">
                    {COVERAGE_STATE_LABELS[shop.coverageState]}
                    {shop.coverageEnd ? ` · current period ends ${formatBillingDate(shop.coverageEnd)}` : ''}
                    {shop.isTrialShop ? ' · this shop has the free trial' : ''}
                    {shop.retentionStatus
                      ? ` · extended retention: ${shop.retentionStatus} until ${formatBillingDate(shop.retentionPeriodEnd)}`
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(shop.coverageState === 'active' || shop.coverageState === 'grace' || shop.coverageState === 'expired' || shop.coverageState === 'none') ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setMode(shop.coverageState === 'none' || shop.coverageState === 'expired' ? 'purchase' : 'renewal')
                        setSelectedShopIds([shop.shopId])
                      }}
                    >
                      {shop.coverageState === 'expired' || shop.coverageState === 'none' ? 'Add plan' : 'Renew'}
                    </Button>
                  ) : null}
                  {shop.arrangement === 'individual' ? (
                    <Button
                      variant="tertiary"
                      onClick={() =>
                        void runAction(
                          () => setShopCancel.mutateAsync({ shopId: shop.shopId, cancel: !shop.cancelAtPeriodEnd }),
                          shop.cancelAtPeriodEnd ? 'This shop will renew at period end.' : 'This shop will not renew at period end.',
                        )
                      }
                    >
                      {shop.cancelAtPeriodEnd ? 'Keep at renewal' : 'Cancel at period end'}
                    </Button>
                  ) : null}
                  {shop.retentionStatus ? (
                    <Button
                      variant="tertiary"
                      onClick={() =>
                        void runAction(
                          () => setRetentionCancel.mutateAsync({ shopId: shop.shopId, cancel: shop.retentionStatus === 'active' }),
                          'Extended retention cancellation updated.',
                        )
                      }
                    >
                      Cancel retention at period end
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {bundleGroups.map(([, members]) =>
          members.map((shop) => (
            <p key={shop.shopId} className="mt-2 text-sm text-muted">
              {shop.shopName} is covered by a bundle plan above ({COVERAGE_STATE_LABELS[shop.coverageState]}).
            </p>
          )),
        )}
      </section>

      {/* Purchase flow */}
      <section aria-label="Buy or renew a plan" className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <CreditCard size={18} aria-hidden="true" /> Buy or renew with M-Pesa
        </h2>
        <p className="mt-1 text-sm leading-6 text-muted">
          You will get an M-Pesa STK Push prompt on the phone below. Coverage starts only after M-Pesa
          confirms the payment — entering your PIN alone does not activate a plan.
        </p>

        <div className="mt-4 grid gap-5 md:grid-cols-2">
          <div>
            <p className="text-sm font-semibold text-ink">What do you need?</p>
            <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Payment type">
              {(Object.keys(MODE_LABELS) as FlowMode[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={mode === value}
                  onClick={() => setMode(value)}
                  className={`min-h-11 rounded-xl px-3.5 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                    mode === value ? 'bg-brand text-white' : 'border border-line bg-white text-ink hover:bg-canvas'
                  }`}
                >
                  {MODE_LABELS[value]}
                </button>
              ))}
            </div>

            {(mode === 'renewal' || mode === 'upgrade') ? (
              <label className="mt-4 block text-sm text-muted">
                Bundle
                <select
                  aria-label="Bundle"
                  className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink"
                  value={derivedBundleId}
                  onChange={(event) => setBundleId(event.target.value)}
                >
                  <option value="">No bundle (individual shops)</option>
                  {bundleList.map((bundle) => (
                    <option key={bundle.id} value={bundle.id}>
                      Bundle · {bundle.capacity} shops · ends {formatBillingDate(bundle.periodEnd)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <p className="mt-4 text-sm font-semibold text-ink">Shops</p>
            <div className="mt-2 space-y-2">
              {shops.map((shop) => (
                <label key={shop.shopId} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-sm text-ink hover:bg-canvas">
                  <input
                    type="checkbox"
                    checked={selectedShopIds.includes(shop.shopId)}
                    onChange={() => toggleShop(shop.shopId)}
                    className="h-5 w-5 shrink-0 accent-[#0f7a4d]"
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {shop.shopName}
                    <span className="text-muted"> · {COVERAGE_STATE_LABELS[shop.coverageState]}</span>
                  </span>
                </label>
              ))}
              {shops.length === 0 ? <p className="text-sm text-muted">No shops found.</p> : null}
            </div>
          </div>

          <div>
            <p className="text-sm font-semibold text-ink">Billing period</p>
            <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Billing period">
              {BILLING_PERIODS.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={months === value}
                  onClick={() => setMonths(value)}
                  className={`min-h-11 rounded-xl px-3 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                    months === value ? 'bg-brand text-white' : 'border border-line bg-white text-ink hover:bg-canvas'
                  }`}
                >
                  {value} {value === 1 ? 'month' : 'months'}
                  <span className="block text-xs font-medium opacity-80">
                    {discountPercentForPeriod(value) > 0 ? `Save ${discountPercentForPeriod(value)}%` : 'Standard price'}
                  </span>
                </button>
              ))}
            </div>

            <label className="mt-4 block text-sm font-semibold text-ink">
              M-Pesa phone number
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0712 345 678"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                className="mt-1.5 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
            </label>

            <div className="mt-4 rounded-xl bg-canvas px-4 py-3 text-sm text-muted" role="status">
              {mode === 'upgrade' ? (
                <span>Adding shops to a bundle is charged pro-rata for the rest of the bundle period. The exact amount is confirmed when the payment prompt is created.</span>
              ) : quote.isLoading ? (
                <span>Calculating the exact total…</span>
              ) : quote.data ? (
                <span>
                  {quote.data.shopCount} shop{quote.data.shopCount === 1 ? '' : 's'} × {months} {months === 1 ? 'month' : 'months'}
                  {quote.data.discountMinor > 0
                    ? ` · ${formatKes(quote.data.baseMinor)} less ${quote.data.discountPercent}% (${formatKes(quote.data.discountMinor)})`
                    : ''}
                  {' · Total '}
                  <strong className="text-ink">{formatKes(quote.data.totalMinor)}</strong>
                </span>
              ) : (
                <span>Select shops to see the exact total. Prices never change after the prompt is sent.</span>
              )}
              {quote.isError ? <span className="mt-1 block text-red-700">The total could not be calculated for this selection.</span> : null}
            </div>

            {flowMessage ? <p role="status" className="mt-3 text-sm font-medium text-green-700">{flowMessage}</p> : null}
            {flowError ? <p role="alert" className="mt-3 text-sm font-medium text-red-700">{flowError}</p> : null}
            {activeAttempt.data ? (
              <p role="status" className="mt-2 text-sm text-muted">
                Payment status: <strong className="text-ink">{activeAttempt.data.status}</strong>
                {activeAttempt.data.status === 'initiated' ? ' — waiting for M-Pesa confirmation…' : ''}
              </p>
            ) : null}

            <div className="mt-4">
              <Button
                isPending={createPayment.isPending || initiateStkPush.isPending}
                pendingLabel="Sending prompt…"
                onClick={() => void startPayment()}
                disabledReason={selectedShopIds.length === 0 ? 'Select at least one shop first.' : undefined}
                disabled={selectedShopIds.length === 0 || Boolean(activeAttemptId)}
              >
                <CreditCard size={17} aria-hidden="true" className="mr-2" />
                Pay with M-Pesa
              </Button>
              {activeAttemptId ? (
                <Button variant="tertiary" className="ml-2" onClick={() => void activeAttempt.refetch()}>
                  <RefreshCw size={16} aria-hidden="true" className="mr-2" /> Check status
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Recent payments */}
      <section aria-label="Recent payments" className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6">
        <h2 className="text-base font-semibold text-ink">Recent payments</h2>
        {(attempts.data ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-muted">No payment attempts yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {(attempts.data ?? []).map((attempt) => (
              <li key={attempt.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span className="text-ink">
                  {MODE_LABELS[attempt.kind] ?? attempt.kind} · {formatKes(attempt.amountMinor)}
                  {attempt.providerReceiptNumber ? <span className="text-muted"> · Receipt {attempt.providerReceiptNumber}</span> : null}
                </span>
                <span className="rounded-full bg-canvas px-2.5 py-1 text-xs font-bold text-ink">{attempt.status.toUpperCase()}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Snapshots */}
      <section aria-label="Sales snapshots" className="rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6">
        <h2 className="text-base font-semibold text-ink">Sales snapshots</h2>
        <p className="mt-1 text-sm leading-6 text-muted">
          Monthly snapshots are kept for your records. Shops with extended retention get weekly snapshots,
          and detailed orders are only removed after a snapshot has been generated and delivered.
        </p>
        {(snapshots.data ?? []).length === 0 ? (
          <p className="mt-3 text-sm text-muted">No snapshots yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {(snapshots.data ?? []).map((job) => {
              const shop = shops.find((candidate) => candidate.shopId === job.shopId)
              return (
                <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <span className="text-ink">
                    {job.frequency} · {formatBillingDate(job.periodStart)} – {formatBillingDate(job.periodEnd)}
                    {shop ? <span className="text-muted"> · {shop.shopName}</span> : null}
                    <span className="ml-2 rounded-full bg-canvas px-2 py-0.5 text-xs font-bold text-muted">{job.status.toUpperCase()}</span>
                  </span>
                  {job.hasArtifact ? (
                    <Button variant="secondary" isPending={downloadSnapshot.isPending} onClick={() => void download(job.id)}>
                      <Download size={16} aria-hidden="true" className="mr-2" /> Download
                    </Button>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
