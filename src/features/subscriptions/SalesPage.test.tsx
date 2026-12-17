import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/feedback/ToastProvider'
import { SalesPage } from './SalesPage'

vi.mock('../shops/useSellerAccounts', () => ({
  useSellerAccounts: () => ({ data: [{ id: 'account-1' }] }),
}))

vi.mock('./useSales', () => ({
  dateInputToIso: () => null,
  useExportSalesCsv: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSalesLedger: () => ({ data: [], isError: false, isLoading: false, refetch: vi.fn() }),
  useSalesSummary: () => ({ data: [], isError: false, isLoading: false, refetch: vi.fn() }),
}))

vi.mock('./useSubscriptions', () => ({
  useBillingShops: () => ({ data: [], isError: false, isLoading: false }),
  useRetentionOverview: () => ({ data: [], isError: false, isLoading: false, refetch: vi.fn() }),
  useSnapshotJobs: () => ({ data: [], isError: false, isLoading: false }),
}))

describe('SalesPage collapsible sections', () => {
  it('exposes all section controls as keyboard-operable disclosures', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <ToastProvider>
          <SalesPage />
        </ToastProvider>
      </MemoryRouter>,
    )

    for (const title of ['Sales by shop', 'Order-record cleaning', 'Order ledger']) {
      const toggle = screen.getByRole('button', { name: title })
      expect(toggle).toHaveAttribute('aria-expanded', 'false')
      expect(toggle).toHaveAttribute('aria-controls')
      toggle.focus()
      await user.keyboard('{Enter}')
      expect(toggle).toHaveAttribute('aria-expanded', 'true')
      await user.keyboard(' ')
      expect(toggle).toHaveAttribute('aria-expanded', 'false')
    }
  })
})
