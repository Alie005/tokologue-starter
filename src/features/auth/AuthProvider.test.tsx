import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AuthProvider } from './AuthProvider'
import { useAuth } from './auth-context'

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: false,
  supabase: null,
}))

function StatusConsumer() {
  const { status, isLoading } = useAuth()
  return <span>status: {status} (loading: {String(isLoading)})</span>
}

describe('AuthProvider', () => {
  it('provides an unconfigured status when Supabase env is absent', () => {
    render(
      <AuthProvider>
        <StatusConsumer />
      </AuthProvider>,
    )

    expect(screen.getByText('status: unconfigured (loading: false)')).toBeInTheDocument()
  })

  it('throws when useAuth is used outside the provider', () => {
    expect(() => render(<StatusConsumer />)).toThrow()
  })
})