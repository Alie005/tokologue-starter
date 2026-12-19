import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CreditCard, RefreshCw } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { useToast } from '../../components/feedback/toast-context'
import { formatKes } from '../products/money'
import {
  BILLING_PERIODS,
  bundleTierForCount,
  bundleTierLabel,
  discountPercentForPeriod,
  isFinalAttemptStatus,
  purchaseConfigError,
  retentionSelectionsFromRecord,
  retentionTotalMinor,
  type BillingPeriodMonths,
  type BillingShop,
  type PurchaseFlowMode,
  type SubscriptionBundle,
} from './billing'

import { ShopSelectDropdown, type ShopEligibility } from './ShopSelectDropdown'
import {
  useCreateSubscriptionPayment,
  useInitiateStkPush,
  usePaymentAttempt,
  usePurchaseQuote,
} from './useSubscriptions'

export interface PurchasePreset {
  mode: PurchaseFlowMode
  shopIds: string[]
  bundleId: string | null
}

interface PurchaseFlowProps {
  shops: BillingShop[]
  bundles: SubscriptionBundle[]
  preset?: PurchasePreset | null
  onSucceeded?: () => void
}

type Experience = 'intro' | 'guided' | 'onepage'
type StepId = 'arrangement' | 'shops' | 'tier' | 'duration' | 'retention' | 'preview'



function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export function PurchaseFlow({ shops, bundles, preset, onSucceeded }: PurchaseFlowProps) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const mode: PurchaseFlowMode = preset?.mode ?? 'purchase'

  const [experience, setExperience] = useState<Experience>('intro')
  const [stepIndex, setStepIndex] = useState(0)
  const [arrangement, setArrangement] = useState<'individual' | 'bundle'>(() => {
    if (preset?.mode === 'upgrade') return 'bundle'
    if (preset?.mode === 'renewal' && preset.bundleId) return 'bundle'
    return 'individual'
  })
  const [shopIds, setShopIds] = useState<string[]>(preset?.shopIds ?? [])
  const [bundleId, setBundleId] = useState<string>(preset?.bundleId ?? '')
  const [months, setMonths] = useState<BillingPeriodMonths>(1)
  const [retention, setRetention] = useState<Record<string, number>>({})
  const [phone, setPhone] = useState('')
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null)
  const [flowError, setFlowError] = useState<string | null>(null)
  const [flowMessage, setFlowMessage] = useState<string | null>(null)

  const createPayment = useCreateSubscriptionPayment()
  const initiateStkPush = useInitiateStkPush()
  const activeAttempt = usePaymentAttempt(activeAttemptId)

  const targetBundle = useMemo(
    () => bundles.find((bundle) => bundle.id === bundleId) ?? null,
    [bundles, bundleId],
  )
  const bundleMemberShopIds = useMemo(
    () => shops.filter((shop) => shop.bundleId === bundleId).map((shop) => shop.shopId),
    [shops, bundleId],
  )

  const tier = arrangement === 'bundle' && mode === 'purchase' ? bundleTierForCount(shopIds.length) : null
  const retentionSelections = useMemo(() => retentionSelectionsFromRecord(retention), [retention])
  const retentionTotal = retentionTotalMinor(retentionSelections)

  const configError = purchaseConfigError({
    mode,
    arrangement,
    shopIds,
    bundleId: mode === 'purchase' ? null : bundleId || null,
    months,
    bundleMemberShopIds: mode === 'renewal' && bundleId ? bundleMemberShopIds : undefined,
    bundleMemberCount: mode === 'upgrade' ? bundleMemberShopIds.length : undefined,
  })

  const quoteInput =
    mode !== 'upgrade' && configError === null
      ? {
          shopIds,
          months,
          bundleCapacity:
            mode === 'purchase' && arrangement === 'bundle'
              ? tier
              : mode === 'renewal' && bundleId
                ? (targetBundle?.capacity ?? null)
                : null,
          retentionSelections,
        }
      : null
  const quote = usePurchaseQuote(quoteInput)

  const steps: StepId[] = useMemo(() => {
    if (mode === 'purchase') {
      return arrangement === 'bundle'
        ? ['arrangement', 'shops', 'tier', 'duration', 'retention', 'preview']
        : ['arrangement', 'shops', 'duration', 'retention', 'preview']
    }
    if (mode === 'renewal') return ['shops', 'duration', 'retention', 'preview']
    return ['shops', 'retention', 'preview']
  }, [mode, arrangement])

  useEffect(() => {
    setStepIndex((current) => Math.min(current, steps.length - 1))
  }, [steps.length])

  useEffect(() => {
    const status = activeAttempt.data?.status
    if (status === 'succeeded') {
      toast.success('Payment confirmed. Your plan coverage has been updated.')
      setActiveAttemptId(null)
      setFlowMessage(null)
      setFlowError(null)
      setShopIds([])
      setRetention({})
      void queryClient.invalidateQueries({ queryKey: ['billing-shops'] })
      void queryClient.invalidateQueries({ queryKey: ['subscription-bundles'] })
      void queryClient.invalidateQueries({ queryKey: ['payment-attempts'] })
      onSucceeded?.()
    } else if (status === 'failed') {
      const reason = activeAttempt.data?.failureReason
      setFlowError(
        reason
          ? `Payment not completed: ${reason} Your plan coverage has not changed.`
          : 'The payment was not completed. Your plan coverage has not changed — you can try again.',
      )
      setFlowMessage(null)
      setActiveAttemptId(null)
    } else if (status === 'abandoned') {
      setFlowError(
        'We could not confirm a final M-Pesa result for this payment. Your plan coverage has not changed. If money was deducted, check your M-Pesa message before trying again.',
      )
      setFlowMessage(null)
      setActiveAttemptId(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAttempt.data?.status, activeAttempt.data?.failureReason])

  function toggleShop(shopId: string) {
    setShopIds((current) => {
      if (current.includes(shopId)) return current.filter((id) => id !== shopId)
      const singleSelect =
        (mode === 'purchase' && arrangement === 'individual') ||
        (mode === 'renewal' && !bundleId)
      if (singleSelect) return [shopId]
      return [...current, shopId]
    })
  }

  function eligibilityFor(shop: BillingShop): ShopEligibility {
    if (mode === 'purchase') {
      if (
        shop.coverageState === 'active' ||
        shop.coverageState === 'grace' ||
        shop.coverageState === 'pending'
      ) {
        return { eligible: false, reason: 'Already has a plan — renew it instead.' }
      }
      return { eligible: true }
    }
    if (mode === 'renewal') {
      if (bundleId) {
        return shop.bundleId === bundleId
          ? { eligible: true }
          : { eligible: false, reason: 'Not in this bundle.' }
      }
      if (shop.arrangement !== 'individual') {
        return { eligible: false, reason: 'Not an individual subscription.' }
      }
      if (shop.coverageState !== 'active' && shop.coverageState !== 'grace') {
        return { eligible: false, reason: 'No active individual plan to renew.' }
      }
      return { eligible: true }
    }
    if (!bundleId) return { eligible: false, reason: 'Choose a bundle first.' }
    if (shop.bundleId) return { eligible: false, reason: 'Already in a bundle.' }
    if (
      shop.coverageState === 'active' ||
      shop.coverageState === 'grace' ||
      shop.coverageState === 'pending'
    ) {
      return { eligible: false, reason: 'Already has a plan.' }
    }
    return { eligible: true }
  }

  function selectAllEligible(eligibleIds: string[]) {
    if (mode === 'upgrade') {
      setShopIds((current) =>
        Array.from(new Set([...current, ...eligibleIds])).slice(0, 500),
      )
      return
    }
    setShopIds(eligibleIds.slice(0, 500))
  }

  function changeArrangement(next: 'individual' | 'bundle') {
    setArrangement(next)
    if (next === 'individual') setShopIds((current) => current.slice(0, 1))
  }

  function changeBundle(nextBundleId: string) {
    setBundleId(nextBundleId)
    if (mode === 'renewal') {
      setShopIds(shops.filter((shop) => shop.bundleId === nextBundleId).map((shop) => shop.shopId))
    } else {
      setShopIds([])
    }
  }

  function toggleRetentionShop(shopId: string, enabled: boolean) {
    setRetention((current) => {
      const next = { ...current }
      if (enabled) next[shopId] = next[shopId] ?? 1
      else delete next[shopId]
      return next
    })
  }

  async function startPayment() {
    setFlowError(null)
    setFlowMessage(null)
    if (configError) {
      setFlowError(configError)
      return
    }
    if ((mode === 'renewal' || mode === 'upgrade') && !bundleId && mode === 'upgrade') {
      setFlowError('Choose a bundle first.')
      return
    }
    try {
      const attemptId = await createPayment.mutateAsync({
        kind: mode,
        shopIds,
        months: mode === 'upgrade' ? ((targetBundle?.billingPeriodMonths as BillingPeriodMonths) ?? 1) : months,
        phoneNumber: phone,
        bundleId: mode === 'purchase' ? null : bundleId || null,
        bundleCapacity: mode === 'purchase' && arrangement === 'bundle' ? tier : null,
        retentionSelections,
      })
      setActiveAttemptId(attemptId)
      setFlowMessage('Sending payment request to M-Pesa. This is not a payment confirmation yet.')
      const result = await initiateStkPush.mutateAsync(attemptId)
      setFlowMessage(
        (result?.message || 'M-Pesa prompt sent. Check your phone and enter your PIN.') +
          ' We are waiting for M-Pesa confirmation.',
      )
    } catch (error) {
      setFlowMessage(null)
      setFlowError(errorMessage(error, 'Could not start the payment.'))
    }
  }

  const arrangementSection = (
    <div>
      <p className="text-sm font-semibold text-ink">How would you like to pay for your shops?</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2" role="group" aria-label="Plan type">
        <label className={`flex cursor-pointer items-start gap-3 rounded-none border p-4 transition ${arrangement === 'individual' ? 'border-brand bg-brand-soft/50' : 'border-line bg-white hover:bg-canvas'}`}>
          <input
            type="checkbox"
            name="payment-arrangement"
            className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
            checked={arrangement === 'individual'}
            onChange={() => changeArrangement('individual')}
          />
          <div>
            <span className="block text-sm font-semibold text-ink">Individual shop subscription</span>
            <span className="mt-0.5 block text-xs leading-5 text-muted">Covers one selected shop.</span>
          </div>
        </label>
        <label className={`flex cursor-pointer items-start gap-3 rounded-none border p-4 transition ${arrangement === 'bundle' ? 'border-brand bg-brand-soft/50' : 'border-line bg-white hover:bg-canvas'}`}>
          <input
            type="checkbox"
            name="payment-arrangement"
            className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
            checked={arrangement === 'bundle'}
            onChange={() => changeArrangement('bundle')}
          />
          <div>
            <span className="block text-sm font-semibold text-ink">Bundle subscription</span>
            <span className="mt-0.5 block text-xs leading-5 text-muted">Covers a group of selected shops, in tiers of 5 up to 500. Unused bundle slots are charged at KES 250 per month.</span>
          </div>
        </label>
      </div>
    </div>
  )

  const bundlePicker =
    mode !== 'purchase' ? (
      <label className="block text-sm text-muted">
        Bundle
        <select
          aria-label="Bundle"
          className="mt-1.5 w-full rounded-none border border-line bg-white px-3 py-2.5 text-base text-ink"

          value={bundleId}
          onChange={(event) => changeBundle(event.target.value)}
        >
          <option value="">No bundle (individual shops)</option>
          {bundles.map((bundle) => (
            <option key={bundle.id} value={bundle.id}>
              Bundle Â· {bundle.capacity} shops
            </option>
          ))}
        </select>
      </label>
    ) : null

  const shopsSection = (
    <div>
      {bundlePicker}
      <p className="mt-4 text-sm font-semibold text-ink">Shops covered by this plan</p>
      <p className="mt-0.5 text-sm text-muted">
        {mode === 'purchase' && arrangement === 'individual'
          ? 'Select exactly one shop.'
          : mode === 'upgrade'
            ? 'Select the shops to add to the bundle.'
            : 'Select the shops this payment covers.'}
      </p>
      <div className="mt-2">
        <ShopSelectDropdown
          shops={shops}
          selectedIds={shopIds}
          onToggle={toggleShop}
          onSelectAll={selectAllEligible}
          onClear={() => setShopIds([])}
          eligibilityFor={eligibilityFor}
          allowSelectAll={
            !((mode === 'purchase' && arrangement === 'individual') ||
              (mode === 'renewal' && !bundleId))
          }
        />
      </div>
      {shops.length === 0 ? <p className="mt-2 text-sm text-muted">No shops found.</p> : null}
    </div>
  )

  const tierSection =
    mode === 'purchase' && arrangement === 'bundle' ? (
      <div className="rounded-none bg-canvas px-4 py-3 text-sm text-ink" role="status">

        {tier === null ? (
          <span>Select shops to see your bundle tier. Bundles cover up to 500 shops.</span>
        ) : (
          <>
            <strong>{bundleTierLabel(tier)}</strong>
            <span className="block text-muted">
              {shopIds.length} of {tier} shops selected
              {shopIds.length === tier
                ? '. These shops will be covered — please confirm they are the right ones.'
                : ` — the ${tier - shopIds.length} unused ${
                    tier - shopIds.length === 1 ? 'slot is' : 'slots are'
                  } charged at KES 250 per month.`}
            </span>
          </>
        )}
      </div>
    ) : null

  const durationSection = mode !== 'upgrade' && (
    <div>
      <p className="text-sm font-semibold text-ink">Subscription duration</p>
      <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Billing period">
        {BILLING_PERIODS.map((value) => (
          <label
            key={value}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-none border p-3 text-center text-sm font-semibold transition ${months === value ? 'border-brand bg-brand-soft/50 text-brand-dark' : 'border-line bg-white text-ink hover:bg-canvas'}`}
          >
            <span className="flex items-center gap-2">
              <input
                type="checkbox"
                name="subscription-duration"
                className="h-4 w-4 shrink-0 accent-brand"
                checked={months === value}
                onChange={() => setMonths(value)}
              />
              {value} {value === 1 ? 'month' : 'months'}
            </span>
            <span className="mt-1 block text-xs font-medium opacity-80">
              {discountPercentForPeriod(value) > 0 ? `Save ${discountPercentForPeriod(value)}%` : 'Standard price'}
            </span>
          </label>
        ))}
      </div>
    </div>
  )

  const retentionSection = (
    <div className="border-t border-line pt-6">
      <p className="text-sm font-semibold text-ink">Extended order-record retention</p>
      <p className="mt-0.5 text-sm leading-6 text-muted">
        Standard monthly cleaning of detailed order records is free (1 month included). Keeping records
        longer costs KES 50 per shop for each additional month.
      </p>
      <div className="mt-4">
        <ShopSelectDropdown
          shops={shops}
          selectedIds={Object.keys(retention)}
          onToggle={(shopId) => {
            const isEnabled = shopId in retention
            toggleRetentionShop(shopId, !isEnabled)
          }}
          onSelectAll={(eligibleIds) => {
            eligibleIds.forEach(shopId => toggleRetentionShop(shopId, true))
          }}
          onClear={() => setRetention({})}
          eligibilityFor={(_shop) => ({ eligible: true })}
          allowSelectAll={true}
          title="Extended order-record retention"
        />
        <div className="mt-4 space-y-3">
          {shops.filter(shop => shop.shopId in retention).map((shop) => {
            const totalMonths = retention[shop.shopId] ?? 1
            const extraMonths = Math.max(0, totalMonths - 1)
            const charge = extraMonths * 5000
            return (
            <div key={shop.shopId} className="flex flex-wrap items-center gap-4">
                <span className="min-w-[120px] font-medium text-ink">{shop.shopName}</span>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    max="12"
                    className="w-16 rounded-none border border-line px-2 py-1.5 text-sm text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand"
                    value={totalMonths}
                    onChange={(event) => {
                      const val = Math.min(12, Math.max(1, Number(event.target.value)))
                      setRetention((current) => ({ ...current, [shop.shopId]: val }))
                    }}
                  />
                  <span className="text-sm text-muted">months</span>
                </div>

                <span className="text-sm text-muted">
                  {totalMonths} months: 1 included, {extraMonths} extra @ KES 50 = {formatKes(charge)}
                </span>
              </div>
            )
          })}
        </div>
      </div>
      {retentionSelections.length > 0 ? (
        <p className="mt-4 text-sm font-semibold text-ink" role="status">
          Aggregate extended retention cost: {formatKes(retentionTotal)}
        </p>
      ) : null}
    </div>
  )





  const breakdown =
    mode === 'upgrade' ? (
      <div className="rounded-none bg-canvas px-4 py-3 text-sm text-muted" role="status">

        <p>
          Shop subscription:{' '}
          <strong className="text-ink">pro-rata for the rest of the bundle period</strong> — the exact
          amount is confirmed when the payment prompt is created.
        </p>
        <p className="mt-1">
          Extended retention: <strong className="text-ink">{formatKes(retentionTotal)}</strong>
        </p>
        {configError ? <p className="mt-1 text-red-700">{configError}</p> : null}
      </div>
    ) : (
      <div className="bg-brand-dark p-6" role="status">
        <table className="w-full text-sm text-white">
          <tbody>
            <tr>
              <th scope="row" className="py-2 text-left font-medium text-white/80">Shop subscription</th>
              <td className="py-2 text-right text-white">
                {quote.data ? formatKes(quote.data.baseMinor) : '…'}
                {quote.data && quote.data.unusedSlots > 0 ? (
                  <span className="block text-xs text-white/60">
                    includes {quote.data.unusedSlots} unused bundle{' '}
                    {quote.data.unusedSlots === 1 ? 'slot' : 'slots'} at KES 250/month
                  </span>
                ) : null}
              </td>
            </tr>
            <tr>
              <th scope="row" className="py-2 text-left font-medium text-white/80">
                Subscription discount{quote.data && quote.data.discountPercent > 0 ? ` (${quote.data.discountPercent}%)` : ''}
              </th>
              <td className="py-2 text-right text-white">
                {quote.data && quote.data.discountMinor > 0 ? `−${formatKes(quote.data.discountMinor)}` : formatKes(0)}
              </td>
            </tr>
            <tr>
              <th scope="row" className="py-2 text-left font-medium text-white/80">Extended retention</th>
              <td className="py-2 text-right text-white">{formatKes(quote.data?.retentionMinor ?? retentionTotal)}</td>
            </tr>
            <tr className="border-t border-white/20">
              <th scope="row" className="pt-4 text-left font-semibold text-white">Total payable</th>
              <td className="pt-4 text-right font-semibold text-white">
                {quote.data ? formatKes(quote.data.totalMinor) : '…'}
              </td>
            </tr>
          </tbody>
        </table>
        {configError ? <p className="pt-3 text-sm text-amber-300">{configError}</p> : null}
        {quote.isError ? (
          <p className="pt-3 text-sm text-amber-300">The total could not be calculated for this selection.</p>
        ) : null}
      </div>
    )


  const phoneAndPay = (
    <div>
      <label className="block text-sm font-semibold text-ink">
        M-Pesa phone number
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0712 345 678"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          className="mt-1.5 w-full rounded-none border border-line bg-white px-3.5 py-2.5 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"

        />
      </label>
      {flowMessage ? <p role="status" className="mt-3 text-sm font-medium text-green-700">{flowMessage}</p> : null}
      {flowError ? <p role="alert" className="mt-3 text-sm font-medium text-red-700">{flowError}</p> : null}
      {activeAttempt.data && !isFinalAttemptStatus(activeAttempt.data.status) ? (
        <div role="status" className="mt-3 rounded-none border border-line bg-canvas px-4 py-3 text-sm text-ink">

          <p className="font-medium">Payment status: {activeAttempt.data.status}</p>
          <p className="mt-1 text-muted">
            {activeAttempt.pollWindowElapsed
              ? "Your payment is still awaiting M-Pesa confirmation. We'll continue checking automatically in the background. You can return later or refresh to check its status."
              : 'Waiting for M-Pesa confirmation. This can take a moment after you enter your PIN.'}
          </p>
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          isPending={createPayment.isPending || initiateStkPush.isPending}
          pendingLabel="Sending prompt…"
          onClick={() => void startPayment()}
          disabledReason={configError ?? undefined}
          disabled={Boolean(configError) || (Boolean(activeAttemptId) && !isFinalAttemptStatus(activeAttempt.data?.status ?? ''))}
        >
          <CreditCard size={17} aria-hidden="true" className="mr-2" />
          {activeAttemptId && !isFinalAttemptStatus(activeAttempt.data?.status ?? '') ? 'Payment in progress' : 'Preview and pay'}
        </Button>
        {activeAttemptId ? (
          <Button variant="tertiary" onClick={() => void activeAttempt.refetch()}>
            <RefreshCw size={16} aria-hidden="true" className="mr-2" /> Check status
          </Button>
        ) : null}
      </div>
      <p className="mt-2 text-sm text-muted">
        You will get an M-Pesa STK Push prompt on this phone. Coverage starts only after M-Pesa confirms
        the payment. Do not start another payment for the same purchase unless this one shows a final failed or cancelled result.
      </p>
    </div>
  )

  const previewSection = (
    <div className="space-y-0">
      <p className="pb-6 text-sm font-semibold text-ink">Final preview — check everything, then pay</p>
      {mode === 'purchase' ? (
        <div className="border-t-2 border-line py-6">
          {arrangementSection}
        </div>
      ) : null}
      <div className="border-t-2 border-line py-6">
        {shopsSection}
      </div>
      {tierSection ? (
        <div className="border-t-2 border-line py-6">
          {tierSection}
        </div>
      ) : null}
      {durationSection ? (
        <div className="border-t-2 border-line py-6">
          {durationSection}
        </div>
      ) : null}
      <div className="border-t-2 border-line py-6">
        {retentionSection}
      </div>
      <div className="border-t-2 border-line py-6">
        {breakdown}
      </div>
      <div className="border-t-2 border-line py-6">
        {phoneAndPay}
      </div>
    </div>
  )


  if (experience === 'intro') {
    return (
      <div className="space-y-4">
        <p className="text-lg font-semibold text-ink">Hello!</p>
        <p className="text-sm leading-6 text-muted">
          Would you like to complete this step by step, or fill everything out on one page?
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button onClick={() => { setExperience('guided'); setStepIndex(0) }}>Step by step</Button>
          <Button variant="secondary" onClick={() => setExperience('onepage')}>One-page form</Button>
        </div>
      </div>
    )
  }

  if (experience === 'onepage') {
    return previewSection
  }

  const step = steps[stepIndex]
  const stepContent =
    step === 'arrangement' ? arrangementSection
    : step === 'shops' ? shopsSection
    : step === 'tier' ? tierSection
    : step === 'duration' ? durationSection
    : step === 'retention' ? retentionSection
    : previewSection
  const isLast = stepIndex === steps.length - 1
  const stepError =
    step === 'shops'
      ? mode === 'upgrade' && !bundleId
        ? 'Choose a bundle first.'
        : configError
      : null

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink" aria-live="polite">
          Step {stepIndex + 1} of {steps.length}
        </p>
        {configError === null && !isLast ? (
          <Button variant="tertiary" onClick={() => setStepIndex(steps.length - 1)}>Skip to final preview</Button>
        ) : null}
      </div>
      {stepContent}
      <div className="flex flex-wrap items-center gap-2">
        {stepIndex > 0 ? (
          <Button variant="secondary" aria-label="Previous step" onClick={() => setStepIndex((current) => Math.max(0, current - 1))}>Previous</Button>
        ) : null}
        {step === 'retention' && !isLast ? (
          <Button variant="secondary" onClick={() => setStepIndex(steps.length - 1)}>Skip</Button>
        ) : null}
        {!isLast ? (
          <Button
            aria-label="Next step"
            onClick={() => setStepIndex((current) => Math.min(steps.length - 1, current + 1))}
            disabled={Boolean(stepError)}
            disabledReason={stepError ?? undefined}
          >
            Next
          </Button>
        ) : null}
      </div>
      {stepError && !isLast ? <p className="text-sm text-red-700" role="alert">{stepError}</p> : null}
    </div>
  )
}


