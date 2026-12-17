import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import App from '../../App'
import { AuthContext, type AuthContextValue } from './auth-context'
import { AuthRoute } from './AuthRoute'
import { ProtectedRoute } from './ProtectedRoute'

vi.mock('../shops/useSellerAccounts', () => ({
  useSellerAccounts: () => ({ isLoading: false, isError: false, data: [{ id: 'acc-1' }] }),
  useCreateSellerAccount: () => ({ mutate: vi.fn(), isPending: false }),
  useSellerTrialStatus: () => ({
    data: { status: 'not_started', startedAt: null, endsAt: null, daysRemaining: null },
    isLoading: false,
    isError: false,
  }),
}))

function makeFake(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    session: null,
    user: null,
    status: 'signed-out',
    isLoading: false,
    error: null,
    signIn: () => Promise.resolve({ error: null }),
    signUp: () => Promise.resolve({ error: null, requiresEmailConfirmation: false }),
    signOut: () => Promise.resolve({ error: null }),
    ...overrides,
  }
}

function renderAt(path: string, value: AuthContextValue) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={value}>
        <Routes>
          <Route element={<AuthRoute />}>
            <Route path="/auth" element={<div>auth screen</div>} />
          </Route>
          <Route element={<ProtectedRoute />}>
            <Route path="/workspace" element={<div>protected workspace</div>} />
          </Route>
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  )
}

function AuthProbe() {
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from
  return <div>from:{from ?? 'none'}</div>
}

describe('ProtectedRoute', () => {
  it('redirects signed-out users to /auth preserving path, search and hash', () => {
    render(
      <MemoryRouter initialEntries={['/workspace?tab=orders#top']}>
        <AuthContext.Provider value={makeFake({ status: 'signed-out' })}>
          <Routes>
            <Route element={<ProtectedRoute />}>
              <Route path="/workspace" element={<div>protected workspace</div>} />
            </Route>
            <Route path="/auth" element={<AuthProbe />} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    )

    expect(screen.getByText('from:/workspace?tab=orders#top')).toBeInTheDocument()
  })

  it('renders protected content for signed-in users', () => {
    renderAt('/workspace', makeFake({ status: 'signed-in' }))
    expect(screen.getByText('protected workspace')).toBeInTheDocument()
  })

  it('shows the configuration notice when unconfigured', () => {
    renderAt('/workspace', makeFake({ status: 'unconfigured' }))
    expect(screen.getByText(/Supabase is not configured/i)).toBeInTheDocument()
    expect(screen.queryByText('protected workspace')).not.toBeInTheDocument()
  })

  it('shows loading (not protected content) while loading', () => {
    renderAt('/workspace', makeFake({ status: 'loading' }))
    expect(screen.getByText('Loading Tokologue…')).toBeInTheDocument()
    expect(screen.queryByText('protected workspace')).not.toBeInTheDocument()
  })
})

describe('AuthRoute', () => {
  const renderAuth = (from?: string) =>
    render(
      <MemoryRouter initialEntries={[{ pathname: '/auth', state: from ? { from } : undefined }]}>
        <AuthContext.Provider value={makeFake({ status: 'signed-in' })}>
          <Routes>
            <Route element={<AuthRoute />}>
              <Route path="/auth" element={<div>auth screen</div>} />
            </Route>
            <Route path="/workspace" element={<div>protected workspace</div>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    )

  it('redirects signed-in users to the saved destination (with search and hash)', () => {
    renderAuth('/workspace?x=1#y')
    expect(screen.getByText('protected workspace')).toBeInTheDocument()
    expect(screen.queryByText('auth screen')).not.toBeInTheDocument()
  })

  it('does not loop when the saved destination is /auth', () => {
    renderAuth('/auth')
    expect(screen.getByText('protected workspace')).toBeInTheDocument()
  })

  it('does not loop when the saved destination is /auth with search', () => {
    renderAuth('/auth?x=1')
    expect(screen.getByText('protected workspace')).toBeInTheDocument()
  })

  it('does not loop when the saved destination is /auth with hash', () => {
    renderAuth('/auth#section')
    expect(screen.getByText('protected workspace')).toBeInTheDocument()
  })

  it('does not loop when the saved destination is /auth with search and hash', () => {
    renderAuth('/auth?x=1#section')
    expect(screen.getByText('protected workspace')).toBeInTheDocument()
  })

  it('renders the auth screen for signed-out users', () => {
    renderAt('/auth', makeFake({ status: 'signed-out' }))
    expect(screen.getByText('auth screen')).toBeInTheDocument()
  })
})

describe('routing edge cases (App)', () => {
  const renderApp = (path: string, status: AuthContextValue['status']) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <AuthContext.Provider value={makeFake({ status })}>
            <App />
          </AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>,
    )

  it('shows the NotFound page for unknown routes when signed out', () => {
    renderApp('/does-not-exist', 'signed-out')
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })

  it('redirects / to customer discovery when signed out', async () => {
    renderApp('/discover', 'signed-out')
    expect(await screen.findByRole('heading', { name: 'Browse shops' })).toBeInTheDocument()
  })

  it('redirects / to /workspace when signed in', () => {
    renderApp('/workspace', 'signed-in')
    expect(screen.getByText('Good things start here.')).toBeInTheDocument()
  })

  it('serves /workspace/ (trailing slash) for an authenticated user', () => {
    renderApp('/workspace/', 'signed-in')
    expect(screen.getByText('Good things start here.')).toBeInTheDocument()
  })

  it('does not render protected content while loading', () => {
    renderApp('/workspace', 'loading')
    expect(screen.getByText('Loading Tokologue…')).toBeInTheDocument()
    expect(screen.queryByText('Good things start here.')).not.toBeInTheDocument()
  })

  it('does not render protected content when unconfigured', () => {
    renderApp('/workspace', 'unconfigured')
    expect(screen.getByText(/Supabase is not configured/i)).toBeInTheDocument()
    expect(screen.queryByText('Good things start here.')).not.toBeInTheDocument()
  })
})