import { render, screen } from '@testing-library/react'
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
  it('renders a public shop route for signed-out and signed-in visitors', () => {
    const { rerender } = render(
      <MemoryRouter initialEntries={['/shop/corner-shop']}>
        <AuthContext.Provider value={{ ...signedIn, user: null, status: 'signed-out' }}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter>,
    )
    expect(screen.getByText('Shop not found')).toBeInTheDocument()

    rerender(
      <MemoryRouter initialEntries={['/shop/corner-shop']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter>,
    )
    expect(screen.getByText('Shop not found')).toBeInTheDocument()
  })

  it('renders the seller workspace overview when signed in', () => {
    render(
      <MemoryRouter initialEntries={['/workspace']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter>,
    )

    expect(screen.getByText('Good things start here.')).toBeInTheDocument()
    expect(screen.getByText('Workspace overview')).toBeInTheDocument()
    expect(screen.getByText('SEL-AB12CD34EF56A789')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /tokologue/i })).toHaveAttribute(
      'href',
      import.meta.env.BASE_URL,
    )
  })

  it('opens the shop creation form from the workspace action', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/workspace']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Create a shop' }))

    expect(screen.getByRole('heading', { name: 'Create a shop' })).toBeInTheDocument()
    expect(screen.getByLabelText('Shop name')).toBeInTheDocument()
    expect(screen.getAllByText('Seller account:')).toHaveLength(3)
  })

  it('opens the existing-shop lookup from the workspace action', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/workspace']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Find existing shop' }))

    expect(screen.getByRole('heading', { name: 'Find existing shop' })).toBeInTheDocument()
    expect(screen.getByLabelText('Public URL slug')).toBeInTheDocument()
  })

  it('keeps the account Seller ID unchanged when switching active shops', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/workspace']}>
        <AuthContext.Provider value={signedIn}>
          <App />
        </AuthContext.Provider>
      </MemoryRouter>,
    )

    await user.click(screen.getAllByRole('button', { name: 'Switch to this shop' })[0])

    expect(screen.getAllByText('Corner Shop')).toHaveLength(2)
    expect(screen.getByText('SEL-AB12CD34EF56A789')).toBeInTheDocument()
  })

  it('shows the configuration notice when Supabase is unconfigured', () => {
    render(
      <MemoryRouter initialEntries={['/workspace']}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>,
    )

    expect(screen.getByText(/Supabase is not configured/i)).toBeInTheDocument()
    expect(screen.queryByText('Good things start here.')).not.toBeInTheDocument()
  })
})