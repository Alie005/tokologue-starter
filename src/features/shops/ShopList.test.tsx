import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShopRecord } from './useShops'
import type { SellerAccount } from './useSellerAccounts'
import { ShopList } from './ShopList'

const { shopsState, publishState, lifecycleState, deletionState, useShopsMock } = vi.hoisted(() => ({
  shopsState: {
    accountOne: [] as ShopRecord[],
    accountTwo: [] as ShopRecord[],
    isLoading: false,
    isError: false,
    error: null as Error | null,
    isFetching: false,
    refetch: vi.fn(),
    savedShop: null as ShopRecord | null,
  },
  publishState: {
    mutateAsync: vi.fn(),
    isPending: false,
  },
  lifecycleState: {
    mutateAsync: vi.fn(),
    isPending: false,
  },
  deletionState: {
    mutateAsync: vi.fn(),
    isPending: false,
  },
  useShopsMock: vi.fn(),
}))

vi.mock('./useShops', () => ({
  useShops: (sellerAccountId: string) => useShopsMock(sellerAccountId),
  usePublishShop: () => publishState,
  useUpdateShopStatus: () => lifecycleState,
  useDeleteShop: () => deletionState,
}))

vi.mock('./ShopEditForm', () => ({
  ShopEditForm: ({
    shopId,
    onSaved,
  }: {
    shopId: string
    onClose: () => void
    onSaved: (shop: ShopRecord) => void
  }) => (
    <div>
      <p>Edit workflow for {shopId}</p>
      <button
        type="button"
        onClick={() => shopsState.savedShop && onSaved(shopsState.savedShop)}
      >
        Save shop test
      </button>
    </div>
  ),
}))

const sellerAccounts: SellerAccount[] = [
  {
    id: 'account-1',
    sellerId: 'SEL-0000000000000001',
    name: 'First seller account',
    ownerProfileId: 'user-1',
    role: 'owner',
    isOwner: true,
  },
  {
    id: 'account-2',
    sellerId: 'SEL-0000000000000002',
    name: 'Second seller account',
    ownerProfileId: 'user-1',
    role: 'owner',
    isOwner: true,
  },
]

const cornerShop: ShopRecord = {
  id: 'shop-1',
  sellerAccountId: 'account-1',
  name: 'Corner Shop',
  slug: 'corner-shop',
  status: 'published',
  description: 'A neighborhood shop',
}

const marketShop: ShopRecord = {
  id: 'shop-2',
  sellerAccountId: 'account-1',
  name: 'Market',
  slug: 'market',
  status: 'draft',
  description: null,
}

const otherAccountShop: ShopRecord = {
  id: 'shop-3',
  sellerAccountId: 'account-2',
  name: 'Second Account Shop',
  slug: 'second-account-shop',
  status: 'unlisted',
  description: null,
}

beforeEach(() => {
  shopsState.accountOne = [cornerShop, marketShop]
  shopsState.accountTwo = [otherAccountShop]
  shopsState.isLoading = false
  shopsState.isError = false
  shopsState.error = null
  shopsState.isFetching = false
  shopsState.refetch.mockReset()
  shopsState.savedShop = { ...cornerShop, name: 'Corner Market' }
  publishState.mutateAsync.mockReset()
  publishState.isPending = false
  lifecycleState.mutateAsync.mockReset()
  lifecycleState.isPending = false
  deletionState.mutateAsync.mockReset()
  deletionState.isPending = false
  useShopsMock.mockReset()
  useShopsMock.mockImplementation((sellerAccountId: string) => ({
    data: sellerAccountId === 'account-1' ? shopsState.accountOne : shopsState.accountTwo,
    isLoading: shopsState.isLoading,
    isError: shopsState.isError,
    isSuccess: !shopsState.isLoading && !shopsState.isError,
    error: shopsState.error,
    isFetching: shopsState.isFetching,
    refetch: shopsState.refetch,
  }))
})

describe('ShopList', () => {
  it('lists multiple shops with their own slugs, descriptions, and lifecycle states', () => {
    const deletedShop: ShopRecord = {
      ...cornerShop,
      id: 'shop-deleted',
      name: 'Old Shop',
      slug: 'old-shop',
      status: 'deleted',
    }
    shopsState.accountOne = [cornerShop, marketShop, deletedShop]
    render(<ShopList sellerAccounts={sellerAccounts} />)

    expect(screen.getByText('Corner Shop')).toBeInTheDocument()
    expect(screen.getByText('Published')).toBeInTheDocument()
    expect(screen.getByText('A neighborhood shop')).toBeInTheDocument()
    expect(screen.getByText('Market')).toBeInTheDocument()
    expect(screen.getByText('Draft')).toBeInTheDocument()
    const publicLink = screen.getByRole('link', { name: /shop\/corner-shop/ })
    expect(publicLink).toHaveAttribute('href', expect.stringContaining('/shop/corner-shop'))
    expect(publicLink).toHaveAttribute('target', '_blank')
    expect(publicLink).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByRole('link', { name: /shop\/market/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Old Shop')).not.toBeInTheDocument()
  })

  it('switches accounts and displays only the selected account shops', async () => {
    const user = userEvent.setup()
    render(<ShopList sellerAccounts={sellerAccounts} />)

    expect(screen.getByText('Corner Shop')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Seller account'), 'account-2')

    expect(useShopsMock).toHaveBeenLastCalledWith('account-2')
    expect(screen.getByText('Second Account Shop')).toBeInTheDocument()
    expect(screen.queryByText('Corner Shop')).not.toBeInTheDocument()
    expect(screen.getByText('Unlisted')).toBeInTheDocument()
  })

  it('searches shops by name or slug and edits the currently active shop', async () => {
    const user = userEvent.setup()
    render(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    await user.type(screen.getByRole('searchbox', { name: /search shops/i }), 'market')
    expect(screen.getByText('Market')).toBeInTheDocument()
    expect(screen.queryByText('Corner Shop')).not.toBeInTheDocument()

    await user.clear(screen.getByRole('searchbox', { name: /search shops/i }))
    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[0])
    expect(screen.getByRole('button', { name: 'Active shop' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Edit active shop' }))
    expect(screen.getByText('Edit workflow for shop-1')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save shop test' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Corner Market was saved.')
  })

  it('keeps Draft shops visible, selectable, and editable without treating them as published', async () => {
    const user = userEvent.setup()
    render(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    expect(screen.getByText('Market')).toBeInTheDocument()
    expect(screen.getByText('Draft')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[1])
    expect(screen.getByRole('button', { name: 'Active shop' })).toBeDisabled()
    expect(screen.getByText('Active shop', { selector: 'p' }).parentElement).toHaveTextContent(
      'Draft',
    )

    await user.click(screen.getByRole('button', { name: 'Edit active shop' }))
    expect(screen.getByText('Edit workflow for shop-2')).toBeInTheDocument()
  })

  it('requires confirmation and reports successful publication of the active Draft shop', async () => {
    const user = userEvent.setup()
    publishState.mutateAsync.mockResolvedValueOnce({ ...marketShop, status: 'published' })
    render(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[1])
    await user.click(screen.getByRole('button', { name: 'Publish shop' }))

    expect(screen.getByRole('group', { name: 'Confirm shop publication' })).toHaveTextContent(
      'Publishing makes this shop publicly accessible.',
    )
    await user.click(screen.getByRole('button', { name: 'Confirm publish' }))

    expect(publishState.mutateAsync).toHaveBeenCalledWith({ shopId: 'shop-2' })
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Market is now published and publicly accessible.',
    )
  })

  it('prevents duplicate publication submissions while one is in progress', async () => {
    const user = userEvent.setup()
    let resolvePublication!: (shop: ShopRecord) => void
    publishState.mutateAsync.mockImplementation(
      () => new Promise<ShopRecord>((resolve) => { resolvePublication = resolve }),
    )
    render(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[1])
    await user.click(screen.getByRole('button', { name: 'Publish shop' }))
    await user.click(screen.getByRole('button', { name: 'Confirm publish' }))

    expect(screen.getByRole('button', { name: 'Publishing…' })).toBeDisabled()
    expect(publishState.mutateAsync).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Publishing…' }))
    expect(publishState.mutateAsync).toHaveBeenCalledTimes(1)

    resolvePublication({ ...marketShop, status: 'published' })
    expect(await screen.findByRole('status')).toHaveTextContent('Market is now published')
  })

  it('shows publication failures and does not report success', async () => {
    const user = userEvent.setup()
    publishState.mutateAsync.mockRejectedValueOnce({
      code: '42501',
      message: 'row-level security policy violation',
    })
    render(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[1])
    await user.click(screen.getByRole('button', { name: 'Publish shop' }))
    await user.click(screen.getByRole('button', { name: 'Confirm publish' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You do not have permission to publish this shop.',
    )
    expect(screen.queryByText(/is now published/)).not.toBeInTheDocument()
  })

  it('confirms and applies unlisting while preserving the shop identity', async () => {
    const user = userEvent.setup()
    lifecycleState.mutateAsync.mockResolvedValueOnce({ ...cornerShop, status: 'unlisted' })
    render(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[0])
    await user.click(screen.getByRole('button', { name: 'Unlist shop' }))
    expect(screen.getByRole('group', { name: 'Confirm shop status change' })).toHaveTextContent(
      'Its URL and first publication date will be preserved.',
    )
    await user.click(screen.getByRole('button', { name: 'Confirm status change' }))

    expect(lifecycleState.mutateAsync).toHaveBeenCalledWith({
      shopId: 'shop-1',
      status: 'unlisted',
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Corner Shop is now Unlisted.')
  })

  it('routes seller deletion through the confirmed soft-delete workflow', async () => {
    const user = userEvent.setup()
    deletionState.mutateAsync.mockResolvedValueOnce(undefined)
    render(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[0])
    await user.click(screen.getByRole('button', { name: 'Delete shop' }))
    expect(screen.getByRole('group', { name: 'Confirm shop deletion' })).toHaveTextContent(
      'database record will be retained for audit',
    )
    await user.click(screen.getByRole('button', { name: 'Confirm deletion' }))

    expect(deletionState.mutateAsync).toHaveBeenCalledWith({ shopId: 'shop-1' })
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Corner Shop was moved to Deleted.',
    )
  })

  it('switches the active shop within the same seller account', async () => {
    const user = userEvent.setup()
    render(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[0])
    expect(screen.getAllByRole('link', { name: /shop\/corner-shop/ })).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Active shop' })).toBeDisabled()

    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[0])
    expect(screen.getAllByText('Market')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Active shop' })).toBeDisabled()
  })

  it('clears the active shop when switching seller accounts', async () => {
    const user = userEvent.setup()
    render(<ShopList sellerAccounts={sellerAccounts} />)

    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[0])
    expect(screen.getByRole('button', { name: 'Active shop' })).toBeDisabled()

    await user.selectOptions(screen.getByLabelText('Seller account'), 'account-2')

    expect(screen.getByText('No active shop selected.')).toBeInTheDocument()
    expect(screen.getByText('Second Account Shop')).toBeInTheDocument()
    expect(screen.queryByText('Corner Shop')).not.toBeInTheDocument()
  })

  it('clears a selected shop that disappears from the accessible list', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[0])
    expect(screen.getByRole('button', { name: 'Active shop' })).toBeDisabled()

    shopsState.accountOne = [marketShop]
    rerender(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    await waitFor(() => {
      expect(screen.getByText('No active shop selected.')).toBeInTheDocument()
    })
    expect(screen.queryByText('Corner Shop')).not.toBeInTheDocument()
  })

  it('shows loading, empty, error, and retry states', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<ShopList sellerAccounts={[sellerAccounts[0]]} />)

    shopsState.isLoading = true
    rerender(<ShopList sellerAccounts={[sellerAccounts[0]]} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading shops')

    shopsState.isLoading = false
    shopsState.accountOne = []
    rerender(<ShopList sellerAccounts={[sellerAccounts[0]]} />)
    expect(screen.getByText(/No shops yet for this seller account/)).toBeInTheDocument()

    shopsState.isError = true
    shopsState.error = new Error('Shop service unavailable')
    rerender(<ShopList sellerAccounts={[sellerAccounts[0]]} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Shop service unavailable')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(shopsState.refetch).toHaveBeenCalled()
  })

  it('shows an account-scoped empty state when no seller account is available', () => {
    render(<ShopList sellerAccounts={[]} />)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No seller account is available to list shops.',
    )
    expect(useShopsMock).toHaveBeenCalledWith('')
  })
})
