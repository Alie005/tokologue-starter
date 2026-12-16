import { render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/feedback/ToastProvider'
import type { BillingShop } from './billing'
import { BillingPage } from './BillingPage'

const createPaymentMutate = vi.fn()
const initiateStkPushMutate = vi.fn()

function billingShop(overrides: Partial<BillingShop>): BillingShop {
  return {
    shopId: 's1',
    shopName: 'Alpha Shop',
    slug: 'alpha',
    shopStatus: 'published',
    coverageState: 'active',
    coverageSource: 'paid',
    coverageStart: new Date(Date.now() - 86400000).toISOString(),
    coverageEnd: new Date(Date.now() + 30 * 86400000).toISOString(),
    graceEnd: null,
    arrangement: 'individual',
    bundleId: null,
    bundleCapacity: null,
    cancelAtPeriodEnd: false,
    billingPeriodMonths: 1,
    isTrialShop: false,
    trialEndsAt: null,
    retentionStatus: null,
    retentionPeriodEnd: null,
    ...overrides,
  }
}

const shopsFixture: BillingShop[] = [
  billingShop({ shopId: 's1' }),
  billingShop({
    shopId: 's2',
    shopName: 'Beta Shop',
    slug: 'beta',
    shopStatus: 'draft',
    coverageState: 'none',
    coverageSource: 'none',
    coverageEnd: null,
    arrangement: null,
  }),
  billingShop({
    shopId: 's3',
    shopName: 'Gamma Shop',
    slug: 'gamma',
    coverageState: 'trial',
    coverageSource: 'trial',
    coverageEnd: null,
    arrangement: null,
    isTrialShop: true,
  }),
]

vi.mock('../shops/useSellerAccounts', () => ({
  useSellerAccounts: () => ({
    isLoading: false,
    isError: false,
    data: [{ id: 'acc-1', name: 'Account' }],
  }),
}))

vi.mock('./useSubscriptions', () => ({
  useBillingShops: () => ({ isLoading: false, isError: false, data: shopsFixture, refetch: vi.fn() }),
  useSubscriptionBundles: () => ({ isLoading: false, isError: false, data: [], refetch: vi.fn() }),
  usePaymentAttempts: () => ({ isLoading: false, isError: false, data: [], refetch: vi.fn() }),
  useRemoveShopFromBundle: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useScheduleBundleDowngrade: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetBundleCancelAtPeriodEnd: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetRetentionCancelAtPeriodEnd: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetShopCancelAtPeriodEnd: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateSubscriptionPayment: () => ({ mutateAsync: createPaymentMutate, isPending: false }),
  useInitiateStkPush: () => ({ mutateAsync: initiateStkPushMutate, isPending: false }),
  usePaymentAttempt: () => ({ data: undefined, refetch: vi.fn() }),
  usePurchaseQuote: () => ({
    isLoading: false,
    isError: false,
    data: {
      shopCount: 1,
      arrangement: 'individual',
      discountPercent: 15,
      baseMinor: 150000,
      discountMinor: 22500,
      retentionMinor: 5000,
      totalMinor: 132500,
    },
  }),
}))

function renderBilling() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/workspace/billing']}>
        <ToastProvider>
          <BillingPage />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function configureSameSelection(user: ReturnType<typeof userEvent.setup>, guided: boolean) {
  if (guided) {
    await user.click(screen.getByRole('button', { name: 'Step by step' }))
    await user.click(screen.getByRole('button', { name: /Continue/ }))
  } else {
    await user.click(screen.getByRole('button', { name: 'One-page form' }))
  }

  await user.click(screen.getByLabelText('Select Alpha Shop'))

  if (guided) {
    await user.click(screen.getByRole('button', { name: /Continue/ }))
  }
  await user.click(screen.getByRole('radio', { name: /6 months/ }))

  if (guided) {
    await user.click(screen.getByRole('button', { name: /Continue/ }))
  }

  await user.click(screen.getByLabelText('Configure extended retention for Alpha Shop'))
  await user.selectOptions(screen.getByLabelText('Retention duration for Alpha Shop'), '2')

  if (guided) {
    await user.click(screen.getByRole('button', { name: 'Skip' }))
  }

  await user.type(screen.getByLabelText(/M-Pesa phone number/), '0712345678')
  await user.click(screen.getByRole('button', { name: /Preview and pay/ }))
}

describe('BillingPage', () => {
  beforeEach(() => {
    createPaymentMutate.mockReset()
    createPaymentMutate.mockResolvedValue('attempt-1')
    initiateStkPushMutate.mockReset()
    initiateStkPushMutate.mockResolvedValue({ message: 'Sent.' })
  })

  it('shows minimal scorecards and no Shop Plans, Sales snapshots or sales-records button', () => {
    renderBilling()

    const overview = screen.getByRole('region', { name: 'Billing overview' })
    expect(within(overview).getByText('2 out of 3')).toBeInTheDocument()
    expect(within(overview).getByText('30 days')).toBeInTheDocument()
    expect(within(overview).getByText('1st day of every month')).toBeInTheDocument()

    expect(screen.queryByRole('heading', { name: 'Shop plans' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Sales snapshots' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /View sales records/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument()
  })

  it('guided flow reaches an editable final preview and pays with the selected configuration', async () => {
    const user = userEvent.setup()
    renderBilling()

    expect(screen.getByText('Hello!')).toBeInTheDocument()
    await configureSameSelection(user, true)

    expect(await screen.findByText(/Final preview/)).toBeInTheDocument()
    expect(screen.getByText('Total payable')).toBeInTheDocument()
    expect(createPaymentMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'purchase',
        shopIds: ['s1'],
        months: 6,
        retentionSelections: [{ shopId: 's1', months: 2 }],
      }),
    )
  })

  it('one-page form can change the duration in the final preview before paying', async () => {
    const user = userEvent.setup()
    renderBilling()

    await configureSameSelection(user, false)

    expect(createPaymentMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'purchase',
        shopIds: ['s1'],
        months: 6,
        retentionSelections: [{ shopId: 's1', months: 2 }],
      }),
    )
  })

  it('guided flow offers a Skip to final preview once the required configuration is complete', async () => {
    const user = userEvent.setup()
    renderBilling()

    await user.click(screen.getByRole('button', { name: 'Step by step' }))
    await user.click(screen.getByRole('button', { name: /Continue/ }))
    await user.click(screen.getByLabelText('Select Alpha Shop'))

    const skip = await screen.findByRole('button', { name: 'Skip to final preview' })
    await user.click(skip)

    expect(await screen.findByText(/Final preview/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Preview and pay/ })).toBeInTheDocument()
  })
})
