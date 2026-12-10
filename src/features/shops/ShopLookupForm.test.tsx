import { render, screen } from '@testing-library/react'
import { ToastProvider } from '../../components/feedback/ToastProvider'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SellerAccount } from './useSellerAccounts'
import type { ShopRecord } from './useShops'
import { ShopLookupForm } from './ShopLookupForm'

const { lookupState, editState, updateMutateAsync } = vi.hoisted(() => ({
  lookupState: {
    data: null as ShopRecord | null,
    error: null as Error | null,
    isLoading: false,
    isError: false,
    isSuccess: false,
    isFetching: false,
    accountId: '',
    slug: '',
  },
  editState: {
    data: null as ShopRecord | null,
    error: null as Error | null,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  },
  updateMutateAsync: vi.fn(),
}))

vi.mock('./useShops', () => ({
  useShopBySlug: (accountId: string, slug: string) => {
    lookupState.accountId = accountId
    lookupState.slug = slug
    return lookupState
  },
  useShop: () => editState,
  useUpdateShop: () => ({ mutateAsync: updateMutateAsync, isPending: false }),
}))

const sellerAccounts: SellerAccount[] = [
  {
    id: 'account-1',
    sellerId: 'SEL-0000000000000001',
    name: 'First account',
    ownerProfileId: 'user-1',
    role: 'owner',
    isOwner: true,
  },
  {
    id: 'account-2',
    sellerId: 'SEL-0000000000000002',
    name: 'Second account',
    ownerProfileId: 'user-2',
    role: 'member',
    isOwner: false,
  },
]

const existingShop: ShopRecord = {
  id: 'shop-1',
  sellerAccountId: 'account-2',
  name: 'Corner Shop',
  slug: 'corner-shop',
  status: 'draft',
  description: 'A neighborhood shop',
}

beforeEach(() => {
  lookupState.data = null
  lookupState.error = null
  lookupState.isLoading = false
  lookupState.isError = false
  lookupState.isSuccess = false
  lookupState.isFetching = false
  lookupState.accountId = ''
  lookupState.slug = ''
  editState.data = existingShop
  editState.error = null
  editState.isLoading = false
  editState.isError = false
  editState.isFetching = false
  editState.refetch.mockReset()
  updateMutateAsync.mockReset()
})

describe('ShopLookupForm', () => {
  it('finds a shop in the selected seller account and opens its editor', async () => {
    const user = userEvent.setup()
    lookupState.data = existingShop
    lookupState.isSuccess = true
    render(<ToastProvider><ShopLookupForm sellerAccounts={sellerAccounts} /></ToastProvider>)

    await user.selectOptions(screen.getByLabelText('Seller account'), 'account-2')
    await user.type(screen.getByLabelText('Public URL slug'), ' corner-shop ')
    await user.click(screen.getByRole('button', { name: 'Find shop' }))

    expect(lookupState.accountId).toBe('account-2')
    expect(lookupState.slug).toBe('corner-shop')
    expect(await screen.findByRole('heading', { name: 'Edit shop' })).toBeInTheDocument()
    expect(screen.getByLabelText('Shop name')).toHaveValue('Corner Shop')
    expect(screen.getByLabelText(/Description/)).toHaveValue('A neighborhood shop')
  })

  it('shows a clear message when no accessible shop matches', async () => {
    const user = userEvent.setup()
    lookupState.isSuccess = true
    render(<ToastProvider><ShopLookupForm sellerAccounts={[sellerAccounts[0]]} /></ToastProvider>)

    await user.type(screen.getByLabelText('Public URL slug'), 'missing-shop')
    await user.click(screen.getByRole('button', { name: 'Find shop' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Shop not found or you don't have access.",
    )
  })

  it('shows authentication and permission errors without opening the editor', async () => {
    const user = userEvent.setup()
    lookupState.error = Object.assign(new Error('Expired session'), {
      code: 'PGRST301',
      status: 401,
    })
    lookupState.isError = true
    render(<ToastProvider><ShopLookupForm sellerAccounts={[sellerAccounts[0]]} /></ToastProvider>)

    await user.type(screen.getByLabelText('Public URL slug'), 'corner-shop')
    await user.click(screen.getByRole('button', { name: 'Find shop' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your session has expired. Sign in again, then retry.',
    )
    expect(screen.queryByRole('heading', { name: 'Edit shop' })).not.toBeInTheDocument()
  })

  it('surfaces database errors from the lookup', async () => {
    const user = userEvent.setup()
    lookupState.error = Object.assign(new Error('Database unavailable'), {
      code: 'XX000',
      status: 500,
    })
    lookupState.isError = true
    render(<ToastProvider><ShopLookupForm sellerAccounts={[sellerAccounts[0]]} /></ToastProvider>)

    await user.type(screen.getByLabelText('Public URL slug'), 'corner-shop')
    await user.click(screen.getByRole('button', { name: 'Find shop' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Database unavailable')
    expect(screen.queryByRole('heading', { name: 'Edit shop' })).not.toBeInTheDocument()
  })

  it('shows the returned shop values after an edit and preserves its slug and identity', async () => {
    const user = userEvent.setup()
    lookupState.data = existingShop
    lookupState.isSuccess = true
    const updatedShop: ShopRecord = {
      ...existingShop,
      name: 'Corner Market',
      description: null,
    }
    updateMutateAsync.mockResolvedValueOnce(updatedShop)
    render(<ToastProvider><ShopLookupForm sellerAccounts={sellerAccounts} /></ToastProvider>)

    await user.selectOptions(screen.getByLabelText('Seller account'), 'account-2')
    await user.type(screen.getByLabelText('Public URL slug'), 'corner-shop')
    await user.click(screen.getByRole('button', { name: 'Find shop' }))
    await screen.findByRole('heading', { name: 'Edit shop' })
    await user.clear(screen.getByLabelText('Shop name'))
    await user.type(screen.getByLabelText('Shop name'), 'Corner Market')
    await user.clear(screen.getByLabelText(/Description/))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Shop updated successfully')
    expect(screen.getByRole('status')).toHaveTextContent('Corner Market')
    expect(screen.getByRole('status')).toHaveTextContent('corner-shop')
    expect(updateMutateAsync).toHaveBeenCalledWith({
      shopId: 'shop-1',
      name: 'Corner Market',
      description: null,
      socialLinks: {},
    })
  })
})
