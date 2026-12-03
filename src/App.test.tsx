import { render, screen } from '@testing-library/react'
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
  useSellerAccounts: () => ({ isLoading: false, isError: false, data: [{ id: 'acc-1' }] }),
  useCreateSellerAccount: () => ({ mutate: vi.fn(), isPending: false }),
}))

const signedIn: AuthContextValue = {
  session: null,
  user: null,
  status: 'signed-in',
  isLoading: false,
  error: null,
  signIn: () => Promise.resolve({ error: null }),
  signUp: () => Promise.resolve({ error: null, requiresEmailConfirmation: false }),
  signOut: () => Promise.resolve({ error: null }),
}

describe('App', () => {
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
    expect(screen.getByRole('link', { name: /tokologue/i })).toHaveAttribute(
      'href',
      import.meta.env.BASE_URL,
    )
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