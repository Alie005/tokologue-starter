import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, CreditCard } from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { useToast } from '../../components/feedback/toast-context'
import { formatKes } from '../products/money'
import { CataloguePagination } from '../products/CataloguePagination'
import { useSellerAccounts } from '../shops/useSellerAccounts'
import {
  COVERAGE_STATE_LABELS,
  countShopsAcceptingOrders,
  formatBillingDate,
  nextRenewalInfo,
  paginateList,
  shopStatusLabel,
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

interface CollapsibleSectionProps {
  id: string
  title: string
  icon?: ReactNode
  open: boolean
  onToggle: () => void
  children: ReactNode
}

function CollapsibleSection({ id, title, icon, open, onToggle, children }: CollapsibleSectionProps) {
  return (
    <div className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={onToggle}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <span className="flex items-center gap-2 text-base font-semibold text-ink">
            {icon}
            {title}
          </span>
          <ChevronDown
            size={19}
            aria-hidden="true"
            className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </h2>
      <div id={`${id}-panel`} hidden={!open}>
        {children}
      </div>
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
  const [subscriptionsPage, setSubscriptionsPage] = useState(1)
  const [billingSection, setBillingSection] = useState<'subscriptions' | 'buy' | 'payments' | null>(null)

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

  const subscriptionsPageData = paginateList(shops, subscriptionsPage, 5)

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
    setBillingSection('buy')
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
        description="Standard operational records are retained for one calendar month. Extended retention is optional and costs KES 50 per month per shop; this preserves eligible sales and order records beyond standard retention. CSV snapshots remain available for 30 days after operational record purging. CSV snapshot availability is separate from operational record retention. Sellers are responsible for downloading and keeping their own business records."
      />

      <div className="mb-6 rounded-2xl border border-line bg-brand-soft p-5">
        <h3 className="font-semibold text-brand-dark">Extend your record retention</h3>
        <p className="mt-1 text-sm text-brand-dark/80">
          Preserve your operational sales and order records beyond the standard one-month retention period. 
          Extended retention costs KES 50 per month per shop.
        </p>
      </div>

      {billingShops.isError ? (
        <ErrorState
          title="Billing could not be loaded"
          message="Your plan details could not be loaded right now."
          onRetry={() => void billingShops.refetch()}
        />
      ) : null}

      {/* Scorecards */}
      <section aria-label="Billing overview" className="mb-6 grid gap-4 sm:grid-cols-2">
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
      <CollapsibleSection
        id="your-subscriptions"
        title="Your subscriptions"
        open={billingSection === 'subscriptions'}
        onToggle={() => setBillingSection((current) => (current === 'subscriptions' ? null : 'subscriptions'))}
      >
        {billingShops.isLoading ? (
          <p className="mt-3 text-sm text-muted">Loading your shops…</p>
        ) : shops.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No shops yet. Create a shop, then add a plan here when you publish it.</p>
        ) : (
          <div className="mt-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm text-muted" role="status">
                {shops.length === 1 ? '1 shop' : `${shops.length} shops`}
              </p>
              {subscriptionsPageData.pageCount > 1 ? (
                <p className="text-sm text-muted" role="status">
                  Page {subscriptionsPageData.currentPage} of {subscriptionsPageData.pageCount}
                </p>
              ) : null}
            </div>
            <div className="rounded-2xl border border-line p-4 sm:p-5" aria-label="Subscriptions and pagination">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-line text-left">
                      <th scope="col" className="px-3 py-2 font-semibold text-muted">Shop name</th>
                      <th scope="col" className="px-3 py-2 font-semibold text-muted">Plan duration</th>
                      <th scope="col" className="px-3 py-2 font-semibold text-muted">Date paid</th>
                      <th scope="col" className="px-3 py-2 font-semibold text-muted">Next paying date</th>
                      <th scope="col" className="px-3 py-2 font-semibold text-muted">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subscriptionsPageData.pageItems.map((shop) => (
                      <tr key={shop.shopId} className="border-b border-line align-top">
                        <td className="px-3 py-3">
                          <p className="font-semibold text-ink">{shop.shopName}</p>
                          <p className="mt-0.5 text-xs text-muted">
                            {shop.arrangement === 'bundle'
                              ? 'Bundle plan'
                              : shop.arrangement === 'individual'
                                ? 'Individual plan'
                                : COVERAGE_STATE_LABELS[shop.coverageState]}
                            {shop.isTrialShop ? ' · free trial' : ''}
                            {shop.retentionStatus
                              ? ` · extended retention until ${formatBillingDate(shop.retentionPeriodEnd)}`
                              : ''}
                          </p>
                          {shop.arrangement !== 'bundle' ? (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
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
                          ) : null}
                        </td>
                        <td className="px-3 py-3 text-ink">
                          {shop.billingPeriodMonths
                            ? `${shop.billingPeriodMonths} ${shop.billingPeriodMonths === 1 ? 'month' : 'months'}`
                            : '—'}
                        </td>
                        <td className="px-3 py-3 text-ink">{formatBillingDate(shop.lastPaidAt ?? null)}</td>
                        <td className="px-3 py-3 text-ink">{formatBillingDate(shop.coverageEnd)}</td>
                        <td className="px-3 py-3 text-ink">{shopStatusLabel(shop.shopStatus)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {subscriptionsPageData.pageCount > 1 ? (
                <CataloguePagination
                  page={subscriptionsPageData.currentPage - 1}
                  totalPages={subscriptionsPageData.pageCount}
                  onPrevious={() => setSubscriptionsPage(Math.max(1, subscriptionsPageData.currentPage - 1))}
                  onNext={() => setSubscriptionsPage(Math.min(subscriptionsPageData.pageCount, subscriptionsPageData.currentPage + 1))}
                />
              ) : null}
            </div>
          </div>
        )}
      </CollapsibleSection>

      {/* Purchase / renewal flow */}
      <div id="buy-or-renew" className="scroll-mt-24">
        <CollapsibleSection
          id="buy-or-renew-panel"
          title="Buy or renew with M-Pesa"
          icon={<CreditCard size={18} aria-hidden="true" />}
          open={billingSection === 'buy'}
          onToggle={() => setBillingSection((current) => (current === 'buy' ? null : 'buy'))}
        >
          <div className="mt-4">
            <PurchaseFlow
              key={`${presetKey}:${preset?.mode ?? 'purchase'}`}
              shops={shops}
              bundles={bundleList}
              preset={preset}
            />
          </div>
        </CollapsibleSection>
      </div>

      {/* Recent payments */}
      <CollapsibleSection
        id="recent-payments"
        title="Recent payments"
        open={billingSection === 'payments'}
        onToggle={() => setBillingSection((current) => (current === 'payments' ? null : 'payments'))}
      >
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
        <p className="mt-3 text-xs text-muted">
          Payment records are retained for audit and reconciliation. Use the actions above each record to hide it
          from this view without deleting the underlying financial record.
        </p>
      </CollapsibleSection>
    </div>
  )
}
