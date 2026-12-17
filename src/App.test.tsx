import { render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import { AuthProvider } from './features/auth/AuthProvider'
import { AuthContext, type AuthContextValue } from './features/auth/auth-context'

vi.mock('./lib/supabase', () => ({
  isSupabaseConfigured: false,
  supabase: null,
}))

vi.mock('./features/shops/useSellerAccounts', () => ({
  useSellerAccounts: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: [
      {
        id: 'acc-1',
        sellerId: 'SEL-AB12CD34EF56A789',
        name: 'Starter account',
        ownerProfileId: 'user-1',
        role: 'owner',
        isOwner: true,
      },
    ],
  }),
  useCreateSellerAccount: () => ({ mutate: vi.fn(), isPending: false }),
  useSellerTrialStatus: () => ({
    data: { status: 'not_started', startedAt: null, endsAt: null, daysRemaining: null },
    isLoading: false,
    isError: false,
  }),
}))
vi.mock('./features/shops/useShops', () => ({
  useCreateShop: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePublishShop: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateShopStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteShop: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useShops: () => ({
    data: [
      {
        id: 'shop-1',
        sellerAccountId: 'acc-1',
        name: 'Corner Shop',
        slug: 'corner-shop',
        status: 'draft',
        description: null,
      },
      {
        id: 'shop-2',
        sellerAccountId: 'acc-1',
        name: 'Market',
        slug: 'market',
        status: 'published',
        description: null,
      },
    ],
    error: null,
    isLoading: false,
    isError: false,
    isSuccess: true,
    isFetching: false,
    refetch: vi.fn(),
  }),
  usePublicShop: () => ({
    data: null,
    isLoading: false,
    isError: false,
  }),
  useShopBySlug: () => ({
    data: null,
    error: null,
    isLoading: false,
    isError: false,
    isSuccess: false,
    isFetching: false,
  }),
}))

const testQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

const signedIn: AuthContextValue = {
  session: null,
  user: { id: 'user-1' } as unknown as AuthContextValue['user'],
  status: 'signed-in',
  isLoading: false,
  error: null,
  signIn: () => Promise.resolve({ error: null }),
  signUp: () => Promise.resolve({ error: null, requiresEmailConfirmation: false }),
  signOut: () => Promise.resolve({ error: null }),
}

describe('App', () => {
  it('renders a public shop route for signed-out and signed-in visitors', async () => {
    const { rerender } = render(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/shop/corner-shop']}>
        <AuthContext.Provider value={{ ...signedIn, user: null, status: 'signed-out' }}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    )
    expect(await screen.findByText('Shop not found')).toBeInTheDocument()

    rerender(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/shop/corner-shop']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    )
    expect(screen.getByText('Shop not found')).toBeInTheDocument()
  })

  it('renders the seller workspace overview when signed in', () => {
    render(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/workspace']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    )

    expect(screen.getByText('Good things start here.')).toBeInTheDocument()
    expect(screen.getByText('Workspace overview')).toBeInTheDocument()
    expect(screen.queryByText('SEL-AB12CD34EF56A789')).not.toBeInTheDocument()
    const tokologueLinks = screen.getAllByRole('link', { name: /tokologue/i })
    expect(tokologueLinks.length).toBeGreaterThanOrEqual(1)
    tokologueLinks.forEach((link) => expect(link).toHaveAttribute('href', '/workspace'))
  })

  it('opens the shop creation form from the workspace action', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/workspace']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Create a shop' }))

    expect(screen.getAllByRole('heading', { name: 'Create a shop' }).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByLabelText('Shop name')).toBeInTheDocument()
    expect(screen.getAllByText('Seller account:').length).toBeGreaterThanOrEqual(1)
  })

  it('has no Find by link entry point on the shops page', () => {
    render(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/workspace/shops']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    )

    expect(screen.queryByRole('button', { name: /Find a shop by its link/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Find existing shop')).not.toBeInTheDocument()
  })

  it('keeps Account out of the sidebar and only in the account menu', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/workspace']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    )

    const sidebar = screen.getByRole('navigation', { name: 'Seller workspace' })
    expect(within(sidebar).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/workspace')
    expect(within(sidebar).getByRole('link', { name: 'Shops' })).toHaveAttribute('href', '/workspace/shops')
    expect(within(sidebar).queryByRole('link', { name: 'Products' })).not.toBeInTheDocument()
    expect(within(sidebar).queryByRole('link', { name: 'Account' })).not.toBeInTheDocument()

    const menuButtons = screen.getAllByRole('button', { name: 'Open account menu' })
    expect(menuButtons.length).toBeGreaterThanOrEqual(1)
    await user.click(menuButtons[0])

    const menu = screen.getByRole('dialog', { name: 'Account' })
    expect(within(menu).getByRole('link', { name: 'Manage account' })).toHaveAttribute('href', '/workspace/account')
    expect(within(menu).getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(within(menu).queryByRole('link', { name: 'Shops' })).not.toBeInTheDocument()
  })

  it('shows the account Seller ID on the account page', () => {
    render(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/workspace/account']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    )

    expect(screen.getByText('SEL-AB12CD34EF56A789')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy Seller ID' })).toBeInTheDocument()
  })

  it('renders client-side sidebar navigation with automatic active state', () => {
    render(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/workspace']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    )

    const overviewLinks = screen.getAllByRole('link', { name: 'Home' })
    expect(overviewLinks.length).toBeGreaterThanOrEqual(1)
    overviewLinks.forEach((link) => {
      expect(link).toHaveAttribute('href', '/workspace')
    })

    expect(screen.queryByRole('link', { name: 'Products' })).not.toBeInTheDocument()

    const shopsLinks = screen.getAllByRole('link', { name: 'Shops' })
    expect(shopsLinks.length).toBeGreaterThanOrEqual(2)
    shopsLinks.forEach((link) => expect(link).toHaveAttribute('href', '/workspace/shops'))

    // Phase 10 refinement: Sales and Notifications live in both the desktop
    // sidebar and the mobile bottom navigation; Pending Orders keeps its
    // authoritative pending-count badge slot in the sidebar.
    const sidebar = screen.getByRole('navigation', { name: 'Seller workspace' })
    expect(within(sidebar).getByRole('link', { name: 'Pending Orders' })).toHaveAttribute('href', '/workspace/orders')
    expect(within(sidebar).getByRole('link', { name: 'Sales' })).toHaveAttribute('href', '/workspace/sales')
    expect(within(sidebar).getByRole('link', { name: /Notifications/ })).toHaveAttribute('href', '/workspace/notifications')

    const mobileNav = screen.getByRole('navigation', { name: 'Seller' })
    expect(within(mobileNav).getByRole('link', { name: 'Sales' })).toHaveAttribute('href', '/workspace/sales')
    expect(within(mobileNav).getByRole('link', { name: /Notifications/ })).toHaveAttribute('href', '/workspace/notifications')
    expect(within(mobileNav).getByRole('link', { name: 'Orders' })).toHaveAttribute('href', '/workspace/orders')

    expect(screen.queryByText('Customers')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Customers' })).not.toBeInTheDocument()
    expect(document.title).toBe('Home · Tokologue')
  })

  it('shows the NotFound page for unknown URLs instead of redirecting', () => {
    render(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/no-such-page']}>
        <AuthContext.Provider value={{ ...signedIn, user: null, status: 'signed-out' }}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    )

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to Tokologue home' })).toHaveAttribute('href', '/')
    expect(document.title).toBe('Page not found · Tokologue')
  })

  it('sends signed-out visitors from the root to customer discovery', async () => {
    render(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/discover']}>
        <AuthContext.Provider value={{ ...signedIn, user: null, status: 'signed-out' }}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter></QueryClientProvider>,
    )

    expect(await screen.findByRole('heading', { name: 'Browse shops' })).toBeInTheDocument()
    const sellerLinks = screen.getAllByRole('link', { name: 'Seller sign in' })
    expect(sellerLinks.length).toBeGreaterThanOrEqual(1)
    sellerLinks.forEach((link) => expect(link).toHaveAttribute('href', '/auth'))
    expect(document.title).toBe('Discover · Tokologue')
  })

  it('shows the configuration notice when Supabase is unconfigured', () => {
    render(
      <QueryClientProvider client={testQueryClient}><MemoryRouter initialEntries={['/workspace']}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter></QueryClientProvider>,
    )

    expect(screen.getByText(/Supabase is not configured/i)).toBeInTheDocument()
    expect(screen.queryByText('Good things start here.')).not.toBeInTheDocument()
  })
})