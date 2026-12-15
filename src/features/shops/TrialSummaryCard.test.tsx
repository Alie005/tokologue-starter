import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { TrialSummaryCard } from './TrialSummaryCard'

const { useSellerTrialStatus } = vi.hoisted(() => ({
  useSellerTrialStatus: vi.fn(),
}))
vi.mock('./useSellerAccounts', () => ({ useSellerTrialStatus }))

describe('TrialSummaryCard', () => {
  it('shows account-scoped active dates and days remaining', () => {
    useSellerTrialStatus.mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        status: 'active',
        startedAt: '2026-12-09T10:00:00.000Z',
        endsAt: '2027-01-08T10:00:00.000Z',
        daysRemaining: 30,
      },
    })

    render(
      <MemoryRouter>
        <TrialSummaryCard sellerAccountId="account-1" />
      </MemoryRouter>,
    )

    expect(useSellerTrialStatus).toHaveBeenCalledWith('account-1')
    expect(screen.getByText('Active')).toBeInTheDocument()
    expect(screen.getByText(/28 days for your first published shop/)).toBeInTheDocument()
    expect(screen.getByText('30 days remaining.')).toBeInTheDocument()
    expect(screen.getByText(/Started:/)).toBeInTheDocument()
    expect(screen.getByText(/Ends:/)).toBeInTheDocument()
  })

  it('explains trial start and expiry without conflating shop status', () => {
    useSellerTrialStatus.mockReturnValue({
      isLoading: false,
      isError: false,
      data: { status: 'not_started', startedAt: null, endsAt: null, daysRemaining: null },
    })
    const { rerender } = render(
      <MemoryRouter>
        <TrialSummaryCard sellerAccountId="account-1" />
      </MemoryRouter>,
    )
    expect(screen.getByText('Not started')).toBeInTheDocument()
    expect(screen.getByText(/begins when the first shop on this account is published/)).toBeInTheDocument()

    useSellerTrialStatus.mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        status: 'expired',
        startedAt: '2026-11-01T10:00:00.000Z',
        endsAt: '2026-12-01T10:00:00.000Z',
        daysRemaining: 0,
      },
    })
    rerender(
      <MemoryRouter>
        <TrialSummaryCard sellerAccountId="account-1" />
      </MemoryRouter>,
    )
    expect(screen.getByText('Expired')).toBeInTheDocument()
    expect(screen.getByText(/shop lifecycle settings remain unchanged/)).toBeInTheDocument()
  })
})
