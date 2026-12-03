import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from './auth-context'
import { AuthScreen } from './AuthScreen'
import { SignOutButton } from './SignOutButton'

function makeFake(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    session: null,
    user: null,
    status: 'signed-out',
    isLoading: false,
    error: null,
    signIn: vi.fn().mockResolvedValue({ error: null }),
    signUp: vi.fn().mockResolvedValue({ error: null, requiresEmailConfirmation: false }),
    signOut: vi.fn().mockResolvedValue({ error: null }),
    ...overrides,
  }
}

function renderWith(value: AuthContextValue) {
  return render(
    <AuthContext.Provider value={value}>
      <AuthScreen />
    </AuthContext.Provider>,
  )
}

describe('AuthScreen', () => {
  it('signs in successfully', async () => {
    const user = userEvent.setup()
    const value = makeFake()
    renderWith(value)

    await user.type(screen.getByLabelText('Email'), 'seller@example.test')
    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(value.signIn).toHaveBeenCalledWith('seller@example.test', 'password123')
    expect(screen.queryByText(/invalid/i)).not.toBeInTheDocument()
  })

  it('shows an error for invalid credentials', async () => {
    const user = userEvent.setup()
    const value = makeFake({
      signIn: vi.fn().mockResolvedValue({ error: new Error('Invalid login credentials') }),
    })
    renderWith(value)

    await user.type(screen.getByLabelText('Email'), 'seller@example.test')
    await user.type(screen.getByLabelText('Password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('Invalid login credentials')).toBeInTheDocument()
  })

  it('registers successfully without email confirmation', async () => {
    const user = userEvent.setup()
    const value = makeFake()
    renderWith(value)

    await user.click(screen.getByRole('button', { name: 'Create an account' }))
    await user.type(screen.getByLabelText('Email'), 'new@example.test')
    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.type(screen.getByLabelText('Confirm password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(value.signUp).toHaveBeenCalledWith('new@example.test', 'password123')
    expect(screen.queryByText('Confirm your email')).not.toBeInTheDocument()
  })

  it('shows the email-confirmation-required state', async () => {
    const user = userEvent.setup()
    const value = makeFake({
      signUp: vi.fn().mockResolvedValue({ error: null, requiresEmailConfirmation: true }),
    })
    renderWith(value)

    await user.click(screen.getByRole('button', { name: 'Create an account' }))
    await user.type(screen.getByLabelText('Email'), 'new@example.test')
    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.type(screen.getByLabelText('Confirm password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText('Confirm your email')).toBeInTheDocument()
    expect(screen.getByText(/new@example.test/)).toBeInTheDocument()
  })

  it('rejects mismatched passwords before calling signUp', async () => {
    const user = userEvent.setup()
    const value = makeFake()
    renderWith(value)

    await user.click(screen.getByRole('button', { name: 'Create an account' }))
    await user.type(screen.getByLabelText('Email'), 'new@example.test')
    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.type(screen.getByLabelText('Confirm password'), 'different')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument()
    expect(value.signUp).not.toHaveBeenCalled()
  })

  it('disables submission and shows progress while signing in', async () => {
    const user = userEvent.setup()
    const value = makeFake({
      signIn: vi.fn().mockReturnValue(new Promise(() => undefined)),
    })
    renderWith(value)

    await user.type(screen.getByLabelText('Email'), 'seller@example.test')
    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    const button = screen.getByRole('button', { name: 'Signing in…' })
    expect(button).toBeDisabled()
  })

  it('resets loading and shows an error when sign-in rejects', async () => {
    const user = userEvent.setup()
    const value = makeFake({
      signIn: vi.fn().mockRejectedValue(new Error('network down')),
    })
    renderWith(value)

    await user.type(screen.getByLabelText('Email'), 'seller@example.test')
    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('network down')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('resets loading and shows an error when sign-up rejects', async () => {
    const user = userEvent.setup()
    const value = makeFake({
      signUp: vi.fn().mockRejectedValue(new Error('network down')),
    })
    renderWith(value)

    await user.click(screen.getByRole('button', { name: 'Create an account' }))
    await user.type(screen.getByLabelText('Email'), 'new@example.test')
    await user.type(screen.getByLabelText('Password'), 'password123')
    await user.type(screen.getByLabelText('Confirm password'), 'password123')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText('network down')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled()
  })
})

describe('SignOutButton', () => {
  it('calls signOut when clicked', async () => {
    const user = userEvent.setup()
    const value = makeFake({ status: 'signed-in' })
    render(
      <AuthContext.Provider value={value}>
        <SignOutButton />
      </AuthContext.Provider>,
    )

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(value.signOut).toHaveBeenCalled()
  })

  it('renders nothing when not signed in', () => {
    const value = makeFake({ status: 'signed-out' })
    render(
      <AuthContext.Provider value={value}>
        <SignOutButton />
      </AuthContext.Provider>,
    )
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  })

  it('resets busy state and shows an error when sign-out rejects', async () => {
    const user = userEvent.setup()
    const value = makeFake({
      status: 'signed-in',
      signOut: vi.fn().mockRejectedValue(new Error('signout failed')),
    })
    render(
      <AuthContext.Provider value={value}>
        <SignOutButton />
      </AuthContext.Provider>,
    )

    await user.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByText('signout failed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled()
  })
})