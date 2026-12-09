import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SellerAccount } from './useSellerAccounts'
import type { ShopRecord } from './useShops'
import { ShopCreationForm } from './ShopCreationForm'

const { mutateAsync, updateMutateAsync, state, shopQuery } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  updateMutateAsync: vi.fn(),
  state: { isPending: false },
  shopQuery: {
    data: null as ShopRecord | null,
    error: null as Error | null,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  },
}))
vi.mock('./useShops', () => ({
  useCreateShop: () => ({ mutateAsync, isPending: state.isPending }),
  useShop: () => shopQuery,
  useUpdateShop: () => ({ mutateAsync: updateMutateAsync, isPending: state.isPending }),
}))

const sellerAccounts: SellerAccount[] = [
  {
    id: 'account-1',
    sellerId: 'SEL-0000000000000001',
    name: 'Account Display Name',
    ownerProfileId: 'user-1',
    role: 'owner',
    isOwner: true,
  },
  {
    id: 'account-2',
    sellerId: 'SEL-0000000000000002',
    name: 'Another Account',
    ownerProfileId: 'user-2',
    role: 'member',
    isOwner: false,
  },
]

const createdShop: ShopRecord = {
  id: 'shop-1',
  sellerAccountId: 'account-2',
  name: 'Corner Shop',
  slug: 'corner-shop',
  status: 'draft',
  description: null,
}

beforeEach(() => {
  mutateAsync.mockReset()
  updateMutateAsync.mockReset()
  state.isPending = false
  shopQuery.data = createdShop
  shopQuery.error = null
  shopQuery.isLoading = false
  shopQuery.isError = false
  shopQuery.isFetching = false
  shopQuery.refetch.mockReset()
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

    await user.click(screen.getByRole('button', { name: 'Edit shop' }))
    expect(screen.getByRole('heading', { name: 'Edit shop' })).toBeInTheDocument()
    expect(screen.getByLabelText('Shop name')).toHaveValue('Corner Shop')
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
