import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/auth-context'
import { SellerAccountGate } from './SellerAccountGate'

const { state, signOut } = vi.hoisted(() => ({
  state: { current: {} as Record<string, unknown> },
  signOut: vi.fn(() => Promise.resolve({ error: null })),
}))
vi.mock('./useSellerAccounts', () => ({
  useSellerAccounts: () => state.current,
  useCreateSellerAccount: () => ({ mutate: vi.fn(), isPending: false }),
}))

const dashboard = <div>dashboard content</div>

const authValue: AuthContextValue = {
  session: null,
  user: { id: 'user-1', email: 'seller@example.com' } as unknown as AuthContextValue['user'],
  status: 'signed-in',
  isLoading: false,
  error: null,
  signIn: vi.fn(),
  signUp: vi.fn(),
  signOut,
}

function renderGate(children: ReactNode = dashboard) {
  return render(
    <AuthContext.Provider value={authValue}>
      <SellerAccountGate>{children}</SellerAccountGate>
    </AuthContext.Provider>,
  )
}

describe('SellerAccountGate', () => {
  it('shows loading with sign-out while accounts load', () => {
    state.current = { isLoading: true }
    renderGate()
    expect(screen.getByText('Loading Tokologue…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(screen.queryByText('dashboard content')).not.toBeInTheDocument()
  })

  it('shows onboarding with sign-out when the user has no account', () => {
    state.current = { isLoading: false, isError: false, data: [] }
    renderGate()
    expect(screen.getByText('Create your seller account')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(screen.queryByText('dashboard content')).not.toBeInTheDocument()
  })

  it('renders children when an account exists', () => {
    state.current = { isLoading: false, isError: false, data: [{ id: 'acc-1' }] }
    renderGate()
    expect(screen.getByText('dashboard content')).toBeInTheDocument()
    expect(screen.queryByText('Create your seller account')).not.toBeInTheDocument()
  })

  it('shows an error with sign-out and retry when loading fails', async () => {
    const user = userEvent.setup()
    const refetch = vi.fn()
    state.current = {
      isLoading: false,
      isError: true,
      error: new Error('boom'),
      refetch,
      isFetching: false,
    }
    renderGate()

    expect(screen.getByText("Couldn't load your seller account")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refetch).toHaveBeenCalled()
  })

  it('invokes sign-out from the recovery screen', async () => {
    const user = userEvent.setup()
    state.current = { isLoading: false, isError: false, data: [] }
    renderGate()

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(signOut).toHaveBeenCalled()
  })

  it('shows children after successful recovery', () => {
    state.current = { isLoading: false, isError: false, data: [] }
    const { rerender } = render(
      <AuthContext.Provider value={authValue}>
        <SellerAccountGate>{dashboard}</SellerAccountGate>
      </AuthContext.Provider>,
    )
    expect(screen.getByText('Create your seller account')).toBeInTheDocument()

    state.current = { isLoading: false, isError: false, data: [{ id: 'acc-1' }] }
    rerender(
      <AuthContext.Provider value={authValue}>
        <SellerAccountGate>{dashboard}</SellerAccountGate>
      </AuthContext.Provider>,
    )
    expect(screen.getByText('dashboard content')).toBeInTheDocument()
    expect(screen.queryByText('Create your seller account')).not.toBeInTheDocument()
  })
})
