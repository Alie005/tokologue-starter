import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { SellerAccount } from './useSellerAccounts'
import { SellerIdCard } from './SellerIdCard'

const sellerAccounts: SellerAccount[] = [
  {
    id: 'internal-account-1',
    sellerId: 'SEL-AB12CD34EF56A789',
    name: 'First seller account',
    ownerProfileId: 'user-1',
    role: 'owner',
    isOwner: true,
  },
  {
    id: 'internal-account-2',
    sellerId: 'SEL-1234567890ABCDEF',
    name: 'Second seller account',
    ownerProfileId: 'user-1',
    role: 'owner',
    isOwner: true,
  },
]

describe('SellerIdCard', () => {
  it('shows the Seller ID for the first available account, not its internal UUID', () => {
    render(<SellerIdCard sellerAccounts={sellerAccounts} />)

    expect(screen.getByText('SEL-AB12CD34EF56A789')).toBeInTheDocument()
    expect(screen.queryByText('internal-account-1')).not.toBeInTheDocument()
  })

  it('copies the selected account Seller ID and displays success feedback', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    render(<SellerIdCard sellerAccounts={sellerAccounts} />)

    await user.click(screen.getByRole('button', { name: 'Copy Seller ID' }))

    expect(writeText).toHaveBeenCalledWith('SEL-AB12CD34EF56A789')
    expect(await screen.findByText('Seller ID copied.')).toBeInTheDocument()
  })

  it('shows the corresponding Seller ID when a different seller account is selected', async () => {
    const user = userEvent.setup()
    render(<SellerIdCard sellerAccounts={sellerAccounts} />)

    await user.selectOptions(screen.getByLabelText('Seller account'), 'internal-account-2')

    expect(screen.getByText('SEL-1234567890ABCDEF')).toBeInTheDocument()
  })

  it('reports clipboard failures clearly', async () => {
    const user = userEvent.setup()
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('clipboard denied')) },
    })
    render(<SellerIdCard sellerAccounts={sellerAccounts} />)

    await user.click(screen.getByRole('button', { name: 'Copy Seller ID' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not copy Seller ID. Please copy it manually.',
    )
  })

  it('shows loading and missing Seller ID states', () => {
    const { rerender } = render(<SellerIdCard sellerAccounts={[]} isLoading />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading Seller ID')
    expect(screen.getByRole('button', { name: 'Copy Seller ID' })).toBeDisabled()

    rerender(<SellerIdCard sellerAccounts={[]} />)
    expect(screen.getByText('Seller ID is currently unavailable.')).toBeInTheDocument()
  })
})
