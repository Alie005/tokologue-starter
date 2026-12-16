import { useMemo, useState } from 'react'
import { CreditCard } from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { useToast } from '../../components/feedback/toast-context'
import { formatKes } from '../products/money'
import { useSellerAccounts } from '../shops/useSellerAccounts'
import {
  COVERAGE_STATE_LABELS,
  countShopsAcceptingOrders,
  formatBillingDate,
  nextRenewalInfo,
  type PurchaseFlowMode,
} from './billing'
import { PurchaseFlow, type PurchasePreset } from './PurchaseFlow'
import {
  useBillingShops,
  usePaymentAttempts,
  useRemoveShopFromBundle,
  useScheduleBundleDowngrade,
  useSetBundleCancelAtPeriodEnd,
  useSetRetentionCancelAtPeriodEnd,
  useSetShopCancelAtPeriodEnd,
  useSubscriptionBundles,
} from './useSubscriptions'

const MODE_LABELS: Record<string, string> = {
  purchase: 'New plan',
  renewal: 'Renew plan',
  upgrade: 'Add shops to a bundle',
  retention_purchase: 'Extended retention',
  retention_renewal: 'Renew extended retention',
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function Scorecard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-ink">{value}</p>
    </div>
  )
}

export function BillingPage() {
  const toast = useToast()
  const { data: sellerAccounts = [] } = useSellerAccounts()
  const account = sellerAccounts[0] ?? null
  const accountId = account?.id ?? ''

  const billingShops = useBillingShops(accountId)
  const bundles = useSubscriptionBundles(accountId)
  const attempts = usePaymentAttempts(accountId)

  const [preset, setPreset] = useState<PurchasePreset | null>(null)
  const [presetKey, setPresetKey] = useState(0)
  const [downgradeCapacities, setDowngradeCapacities] = useState<Record<string, number>>({})

  const setShopCancel = useSetShopCancelAtPeriodEnd()
  const setBundleCancel = useSetBundleCancelAtPeriodEnd()
  const scheduleDowngrade = useScheduleBundleDowngrade()
  const removeShop = useRemoveShopFromBundle()
  const setRetentionCancel = useSetRetentionCancelAtPeriodEnd()

  const shops = billingShops.data ?? []
  const bundleList = bundles.data ?? []

  const accepting = countShopsAcceptingOrders(shops)
  const renewal = nextRenewalInfo(shops)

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

  async function runAction(action: () => Promise<unknown>, success: string) {
    try {
      await action()
      toast.success(success)
    } catch (error) {
      toast.error(errorMessage(error, 'That change could not be saved.'))
    }
  }

  function openFlow(next: PurchasePreset) {
    setPreset(next)
    setPresetKey((current) => current + 1)
    requestAnimationFrame(() => {
      document.getElementById('buy-or-renew')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  if (!account && !billingShops.isLoading) {
    return (
      <div className="max-w-3xl">
        <PageHeader title="Billing" description="Shop plans, payments and subscriptions for your shops." />
        <EmptyState title="No seller account yet" description="Create your seller account to manage billing." />
      </div>
    )
  }

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Billing"
        description="Shop plans are KES 250 per shop per month, paid by M-Pesa. Longer periods save 15% (6 months) or 25% (12 months)."
      />

      {billingShops.isError ? (
        <ErrorState
          title="Billing could not be loaded"
          message="Your plan details could not be loaded right now."
          onRetry={() => void billingShops.refetch()}
        />
      ) : null}

      {/* Scorecards */}
      <section aria-label="Billing overview" className="mb-6 grid gap-4 sm:grid-cols-3">
        <Scorecard
          label="Shops accepting orders"
          value={billingShops.isLoading ? '…' : `${accepting} out of ${shops.length}`}
        />
        <Scorecard
          label="Next renewal"
          value={
            billingShops.isLoading
              ? '…'
              : renewal
                ? `${renewal.days} ${renewal.days === 1 ? 'day' : 'days'}`
                : 'No upcoming renewal'
          }
        />
        <Scorecard label="Billing cycle" value="1st day of every month" />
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
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    onClick={() =>
                      openFlow({
                        mode: 'renewal' as PurchaseFlowMode,
                        shopIds: members.map((member) => member.shopId),
                        bundleId: bundleIdValue,
                      })
                    }
                  >
                    Renew bundle
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      openFlow({ mode: 'upgrade' as PurchaseFlowMode, shopIds: [], bundleId: bundleIdValue })
                    }
                  >
                    Add shops to bundle
                  </Button>
                </div>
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

      {/* Your subscriptions */}
      <section aria-label="Your subscriptions" className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6">
        <h2 className="text-base font-semibold text-ink">Your subscriptions</h2>
        {billingShops.isLoading ? (
          <p className="mt-3 text-sm text-muted">Loading your shops…</p>
        ) : shops.length === 0 ? (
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
                      onClick={() =>
                        openFlow({
                          mode:
                            shop.coverageState === 'none' || shop.coverageState === 'expired'
                              ? 'purchase'
                              : 'renewal',
                          shopIds: [shop.shopId],
                          bundleId: null,
                        })
                      }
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

      {/* Purchase / renewal flow */}
      <section
        id="buy-or-renew"
        aria-label="Buy or renew a plan"
        className="mb-6 scroll-mt-24 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
      >
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
          <CreditCard size={18} aria-hidden="true" /> Buy or renew with M-Pesa
        </h2>
        <div className="mt-4">
          <PurchaseFlow
            key={`${presetKey}:${preset?.mode ?? 'purchase'}`}
            shops={shops}
            bundles={bundleList}
            preset={preset}
          />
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
    </div>
  )
}
