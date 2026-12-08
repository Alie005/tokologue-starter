import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SellerAccount } from './useSellerAccounts'
import type { CreatedShop } from './useShops'
import { ShopCreationForm } from './ShopCreationForm'

const { mutateAsync, state } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  state: { isPending: false },
}))
vi.mock('./useShops', () => ({
  useCreateShop: () => ({ mutateAsync, isPending: state.isPending }),
}))

const sellerAccounts: SellerAccount[] = [
  {
    id: 'account-1',
    name: 'Account Display Name',
    ownerProfileId: 'user-1',
    role: 'owner',
    isOwner: true,
  },
  {
    id: 'account-2',
    name: 'Another Account',
    ownerProfileId: 'user-2',
    role: 'member',
    isOwner: false,
  },
]

const createdShop: CreatedShop = {
  id: 'shop-1',
  sellerAccountId: 'account-2',
  name: 'Corner Shop',
  slug: 'corner-shop',
  status: 'draft',
}

beforeEach(() => {
  mutateAsync.mockReset()
  state.isPending = false
})

describe('ShopCreationForm', () => {
  it('requires a non-blank shop name', async () => {
    const user = userEvent.setup()
    render(<ShopCreationForm sellerAccounts={[sellerAccounts[0]]} onClose={vi.fn()} />)

    await user.type(screen.getByLabelText('Shop name'), '   ')
    await user.click(screen.getByRole('button', { name: 'Create shop' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name for your shop.')
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('creates the shop under the selected account and confirms draft status and slug', async () => {
    const user = userEvent.setup()
    mutateAsync.mockResolvedValueOnce(createdShop)
    render(<ShopCreationForm sellerAccounts={sellerAccounts} onClose={vi.fn()} />)

    await user.selectOptions(screen.getByLabelText('Seller account'), 'account-2')
    await user.type(screen.getByLabelText('Shop name'), '  Corner Shop  ')
    await user.click(screen.getByRole('button', { name: 'Create shop' }))

    expect(mutateAsync).toHaveBeenCalledWith({
      sellerAccountId: 'account-2',
      name: 'Corner Shop',
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Corner Shop is a draft')
    expect(screen.getByRole('status')).toHaveTextContent('corner-shop')
  })

  it('shows a permission error without disguising it as a successful creation', async () => {
    const user = userEvent.setup()
    mutateAsync.mockRejectedValueOnce({ code: '42501', message: 'permission denied' })
    render(<ShopCreationForm sellerAccounts={[sellerAccounts[0]]} onClose={vi.fn()} />)

    await user.type(screen.getByLabelText('Shop name'), 'Corner Shop')
    await user.click(screen.getByRole('button', { name: 'Create shop' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You do not have permission to create a shop under this seller account.',
    )
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('prevents submission while creation is pending', async () => {
    const user = userEvent.setup()
    state.isPending = true
    render(<ShopCreationForm sellerAccounts={[sellerAccounts[0]]} onClose={vi.fn()} />)

    await user.type(screen.getByLabelText('Shop name'), 'Corner Shop')

    expect(screen.getByRole('button', { name: 'Creating shop…' })).toBeDisabled()
    expect(mutateAsync).not.toHaveBeenCalled()
  })
})
