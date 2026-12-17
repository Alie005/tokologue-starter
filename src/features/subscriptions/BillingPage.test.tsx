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
  billingShop({
    shopId: 's1',
    coverageState: 'none',
    coverageSource: 'none',
    coverageEnd: null,
    lastPaidAt: new Date(Date.now() - 86400000).toISOString(),
  }),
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
  billingShop({
    shopId: 's4',
    shopName: 'Delta Shop',
    slug: 'delta',
    shopStatus: 'unlisted',
  }),
]

let shopsOverride: BillingShop[] | null = null

vi.mock('../shops/useSellerAccounts', () => ({
  useSellerAccounts: () => ({
    isLoading: false,
    isError: false,
    data: [{ id: 'acc-1', name: 'Account' }],
  }),
}))

vi.mock('./useSubscriptions', () => ({
  useBillingShops: () => ({ isLoading: false, isError: false, data: shopsOverride ?? shopsFixture, refetch: vi.fn() }),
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
      publishedCount: 1,
      unlistedCount: 0,
      unusedSlots: 0,
      selectedMonthlyMinor: 25000,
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

async function openBuySection(user: ReturnType<typeof userEvent.setup>) {
  const button = screen.getByRole('button', { name: 'Buy or renew with M-Pesa' })
  if (button.getAttribute('aria-expanded') !== 'true') {
    await user.click(button)
  }
}

async function selectAlphaInDropdown(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /Shops \(\d+ selected\)/ }))
  await user.click(screen.getByLabelText('Select Alpha Shop'))
}

async function configureSameSelection(user: ReturnType<typeof userEvent.setup>, guided: boolean) {
  await openBuySection(user)
  if (guided) {
    await user.click(screen.getByRole('button', { name: 'Step by step' }))
    await user.click(screen.getByRole('button', { name: 'Next step' }))
  } else {
    await user.click(screen.getByRole('button', { name: 'One-page form' }))
  }

  await selectAlphaInDropdown(user)

  if (guided) {
    await user.click(screen.getByRole('button', { name: 'Next step' }))
  }
  await user.click(screen.getByRole('radio', { name: /6 months/ }))

  if (guided) {
    await user.click(screen.getByRole('button', { name: 'Next step' }))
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
    shopsOverride = null
    createPaymentMutate.mockReset()
    createPaymentMutate.mockResolvedValue('attempt-1')
    initiateStkPushMutate.mockReset()
    initiateStkPushMutate.mockResolvedValue({ message: 'Sent.' })
  })

  it('shows minimal scorecards and no Shop Plans, Sales snapshots or sales-records button', () => {
    renderBilling()

    const overview = screen.getByRole('region', { name: 'Billing overview' })
    // Gamma (trial) and Delta (unlisted, active) accept orders; Alpha has no plan.
    expect(within(overview).getByText('2 out of 4')).toBeInTheDocument()
    expect(within(overview).getByText('30 days')).toBeInTheDocument()
    expect(within(overview).queryByText('Billing cycle')).not.toBeInTheDocument()
    expect(within(overview).queryByText('1st day of every month')).not.toBeInTheDocument()

    expect(screen.queryByRole('heading', { name: 'Shop plans' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Sales snapshots' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /View sales records/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument()
  })

  it('guided flow reaches an editable final preview and pays with the selected configuration', async () => {
    const user = userEvent.setup()
    renderBilling()

    await openBuySection(user)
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

    await openBuySection(user)
    await user.click(screen.getByRole('button', { name: 'Step by step' }))
    await user.click(screen.getByRole('button', { name: 'Next step' }))
    await selectAlphaInDropdown(user)

    const skip = await screen.findByRole('button', { name: 'Skip to final preview' })
    await user.click(skip)

    expect(await screen.findByText(/Final preview/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Preview and pay/ })).toBeInTheDocument()
  })

  it('shows subscriptions in a five-column table with paid date and shop status', async () => {
    const user = userEvent.setup()
    renderBilling()
    await user.click(screen.getByRole('button', { name: 'Your subscriptions' }))

    const table = screen.getByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'Shop name' })).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Plan duration' })).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Date paid' })).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Next paying date' })).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Status' })).toBeInTheDocument()

    const alphaRow = within(table).getByRole('row', { name: /Alpha Shop/ })
    expect(within(alphaRow).getByText('Published')).toBeInTheDocument()
    expect(within(alphaRow).getByText('1 month')).toBeInTheDocument()
    expect(within(alphaRow).getByText('Individual plan')).toBeInTheDocument()

    const deltaRow = within(table).getByRole('row', { name: /Delta Shop/ })
    expect(within(deltaRow).getByText('Unlisted')).toBeInTheDocument()
  })

  it('paginates the subscriptions table five shops per page', async () => {
    const user = userEvent.setup()
    shopsOverride = Array.from({ length: 6 }, (_, index) =>
      billingShop({
        shopId: `pg${index + 1}`,
        shopName: `Page Shop ${index + 1}`,
        slug: `page-${index + 1}`,
      }),
    )
    renderBilling()
    await user.click(screen.getByRole('button', { name: 'Your subscriptions' }))

    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()
    expect(screen.getByText('Page Shop 1')).toBeInTheDocument()
    expect(screen.queryByText('Page Shop 6')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Next' }))

    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
    expect(screen.getByText('Page Shop 6')).toBeInTheDocument()
    expect(screen.queryByText('Page Shop 1')).not.toBeInTheDocument()
  })

  it('collapses the buy and subscriptions sections while scorecards stay visible', async () => {
    const user = userEvent.setup()
    renderBilling()

    const buyButton = screen.getByRole('button', { name: 'Buy or renew with M-Pesa' })
    const subsButton = screen.getByRole('button', { name: 'Your subscriptions' })
    expect(buyButton).toHaveAttribute('aria-expanded', 'false')
    expect(subsButton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('Hello!')).not.toBeVisible()

    // Scorecards remain visible regardless of collapsible state.
    expect(screen.getByText('2 out of 4')).toBeInTheDocument()

    await user.click(buyButton)
    expect(buyButton).toHaveAttribute('aria-expanded', 'true')
    expect(subsButton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('Hello!')).toBeVisible()

    await user.click(subsButton)
    expect(subsButton).toHaveAttribute('aria-expanded', 'true')
    expect(buyButton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('table')).toBeInTheDocument()
    expect(screen.getByText('2 out of 4')).toBeInTheDocument()
  })

  it('guided flow blocks Next on the shops step until a shop is selected', async () => {
    const user = userEvent.setup()
    renderBilling()

    await openBuySection(user)
    await user.click(screen.getByRole('button', { name: 'Step by step' }))
    await user.click(screen.getByRole('button', { name: 'Next step' }))

    expect(screen.getByText(/Step 2 of 5/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next step' })).toBeDisabled()

    await selectAlphaInDropdown(user)
    expect(screen.getByRole('button', { name: 'Next step' })).not.toBeDisabled()
  })
})
