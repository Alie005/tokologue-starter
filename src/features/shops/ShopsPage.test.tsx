import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/feedback/ToastProvider'
import type { ShopRecord } from './useShops'
import type { SellerAccount } from './useSellerAccounts'
import { ShopsPage } from './ShopsPage'

const { shopsState, accountsState, useShopsMock } = vi.hoisted(() => ({
  shopsState: {
    accountOne: [] as ShopRecord[],
    accountTwo: [] as ShopRecord[],
    isLoading: false,
    isError: false,
    error: null as Error | null,
    isFetching: false,
    refetch: vi.fn(),
  },
  accountsState: { current: [] as SellerAccount[] },
  useShopsMock: vi.fn(),
}))

vi.mock('./useSellerAccounts', () => ({
  useSellerAccounts: () => ({ data: accountsState.current, isLoading: false, isError: false }),
}))
vi.mock('./useShops', () => ({
  useShops: (sellerAccountId: string) => useShopsMock(sellerAccountId),
  useCreateShop: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useShopBySlug: () => ({ data: null, isLoading: false, isError: false }),
}))

const sellerAccounts: SellerAccount[] = [
  { id: 'account-1', sellerId: 'SEL-0000000000000001', name: 'First seller account', ownerProfileId: 'user-1', role: 'owner', isOwner: true },
  { id: 'account-2', sellerId: 'SEL-0000000000000002', name: 'Second seller account', ownerProfileId: 'user-1', role: 'owner', isOwner: true },
]

const cornerShop: ShopRecord = { id: 'shop-1', sellerAccountId: 'account-1', name: 'Corner Shop', slug: 'corner-shop', status: 'published', description: 'A neighborhood shop' }
const marketShop: ShopRecord = { id: 'shop-2', sellerAccountId: 'account-1', name: 'Market', slug: 'market', status: 'draft', description: null }
const otherAccountShop: ShopRecord = { id: 'shop-3', sellerAccountId: 'account-2', name: 'Second Account Shop', slug: 'second-account-shop', status: 'unlisted', description: null }

function renderPage(accounts: SellerAccount[] = sellerAccounts) {
  accountsState.current = accounts
  return render(
    <MemoryRouter>
      <ToastProvider>
        <ShopsPage />
      </ToastProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  window.localStorage.clear()
  shopsState.accountOne = [cornerShop, marketShop]
  shopsState.accountTwo = [otherAccountShop]
  shopsState.isLoading = false
  shopsState.isError = false
  shopsState.error = null
  shopsState.isFetching = false
  shopsState.refetch.mockReset()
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

describe('ShopsPage', () => {
  it('lists multiple shops with their own slugs, descriptions, and lifecycle states', () => {
    const deletedShop: ShopRecord = { ...cornerShop, id: 'shop-deleted', name: 'Old Shop', slug: 'old-shop', status: 'deleted' }
    shopsState.accountOne = [cornerShop, marketShop, deletedShop]
    renderPage()

    expect(screen.getByRole('link', { name: 'Corner Shop' })).toBeInTheDocument()
    expect(screen.getByText('Published')).toBeInTheDocument()
    expect(screen.getByText('A neighborhood shop')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Market' })).toBeInTheDocument()
    expect(screen.getByText('Draft')).toBeInTheDocument()
    const publicLink = screen.getByRole('link', { name: /shop\/corner-shop/ })
    expect(publicLink).toHaveAttribute('href', expect.stringContaining('/shop/corner-shop'))
    expect(publicLink).toHaveAttribute('target', '_blank')
    expect(publicLink).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByRole('link', { name: /shop\/market/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Old Shop')).not.toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Open shop' })[0]).toHaveAttribute('href', '/workspace/shops/shop-1')
    expect(screen.getByLabelText('Current shop')).toHaveValue('shop-1')
    expect(screen.getAllByText('Current shop').length).toBeGreaterThanOrEqual(2)
  })

  it('switches accounts and displays only the selected account shops', async () => {
    const user = userEvent.setup()
    const { container } = renderPage()

    expect(screen.getByRole('link', { name: 'Corner Shop' })).toBeInTheDocument()
    await user.selectOptions(container.querySelector('#shop-list-account') as HTMLSelectElement, 'account-2')

    expect(useShopsMock).toHaveBeenCalledWith('account-2')
    expect(screen.getByText('Second Account Shop')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Corner Shop' })).not.toBeInTheDocument()
    expect(screen.getByText('Unlisted')).toBeInTheDocument()
  })

  it('searches shops by name or slug with a filtered-empty state', async () => {
    const user = userEvent.setup()
    renderPage([sellerAccounts[0]])

    await user.type(screen.getByRole('searchbox', { name: /search shops/i }), 'market')
    expect(screen.getByRole('link', { name: 'Market' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Corner Shop' })).not.toBeInTheDocument()

    await user.clear(screen.getByRole('searchbox', { name: /search shops/i }))
    await user.type(screen.getByRole('searchbox', { name: /search shops/i }), 'nope')
    expect(screen.getByText('No shops match “nope”')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByRole('link', { name: 'Corner Shop' })).toBeInTheDocument()
  })

  it('shows loading, empty, error, and retry states', async () => {
    const user = userEvent.setup()
    const { rerender } = renderPage([sellerAccounts[0]])

    shopsState.isLoading = true
    rerender(
      <MemoryRouter>
        <ToastProvider>
          <ShopsPage />
        </ToastProvider>
      </MemoryRouter>,
    )
    expect(screen.getByRole('status', { name: 'Loading shops' })).toBeInTheDocument()

    shopsState.isLoading = false
    shopsState.accountOne = []
    rerender(
      <MemoryRouter>
        <ToastProvider>
          <ShopsPage />
        </ToastProvider>
      </MemoryRouter>,
    )
    expect(screen.getByText('No shops yet')).toBeInTheDocument()

    shopsState.isError = true
    shopsState.error = new Error('Shop service unavailable')
    rerender(
      <MemoryRouter>
        <ToastProvider>
          <ShopsPage />
        </ToastProvider>
      </MemoryRouter>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Shop service unavailable')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(shopsState.refetch).toHaveBeenCalled()
  })

  it('shows an account-scoped empty state when no seller account is available', () => {
    renderPage([])
    expect(screen.getByRole('alert')).toHaveTextContent('No seller account is available to list shops.')
    expect(useShopsMock).toHaveBeenCalledWith('')
  })

  it('opens the searched shop management page and makes it the current shop', async () => {
    const user = userEvent.setup()
    accountsState.current = [sellerAccounts[0]]
    window.localStorage.setItem('tokologue.lastShopId', 'shop-1')
    render(
      <MemoryRouter initialEntries={['/workspace/shops']}>
        <ToastProvider>
          <Routes>
            <Route path="/workspace/shops" element={<ShopsPage />} />
            <Route path="/workspace/shops/:shopId" element={<p>shop management page</p>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    )

    await user.type(screen.getByRole('searchbox', { name: /search shops/i }), 'market')
    expect(screen.getByRole('link', { name: 'Market' })).toHaveAttribute('href', '/workspace/shops/shop-2')

    await user.click(screen.getByRole('link', { name: 'Market' }))

    expect(await screen.findByText('shop management page')).toBeInTheDocument()
    expect(window.localStorage.getItem('tokologue.lastShopId')).toBe('shop-2')
  })

  it('has no Find by link entry point', () => {
    renderPage([sellerAccounts[0]])
    expect(screen.queryByRole('button', { name: /Find a shop by its link/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Find existing shop')).not.toBeInTheDocument()
  })
})
