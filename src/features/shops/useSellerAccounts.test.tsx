import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/auth-context'
import { useCreateSellerAccount, useSellerAccounts, useSellerTrialStatus } from './useSellerAccounts'

const { fromMock, rpcMock } = vi.hoisted(() => ({ fromMock: vi.fn(), rpcMock: vi.fn() }))
vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: { from: fromMock, rpc: rpcMock },
}))

const user = { id: 'user-1' } as unknown as AuthContextValue['user']

const base: AuthContextValue = {
  session: null,
  user,
  status: 'signed-in',
  isLoading: false,
  error: null,
  signIn: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
}

function makeWrapper(value: AuthContextValue) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
      </QueryClientProvider>
    )
  }
}

beforeEach(() => {
  fromMock.mockReset()
  rpcMock.mockReset()
})

describe('useSellerTrialStatus', () => {
  it('loads authoritative trial status for the selected account', async () => {
    rpcMock.mockResolvedValue({
      data: [{
        status: 'active',
        started_at: '2026-12-09T10:00:00Z',
        ends_at: '2027-01-08T10:00:00Z',
        days_remaining: 30,
      }],
      error: null,
    })

    const { result } = renderHook(() => useSellerTrialStatus('acc-1'), { wrapper: makeWrapper(base) })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(rpcMock).toHaveBeenCalledWith('get_seller_account_trial_status', {
      p_account_id: 'acc-1',
    })
    expect(result.current.data).toEqual({
      status: 'active',
      startedAt: '2026-12-09T10:00:00Z',
      endsAt: '2027-01-08T10:00:00Z',
      daysRemaining: 30,
    })
  })

  it('does not request another account trial when signed out', () => {
    const { result } = renderHook(() => useSellerTrialStatus('acc-1'), {
      wrapper: makeWrapper({ ...base, user: null, status: 'signed-out' }),
    })
    expect(result.current.isFetching).toBe(false)
    expect(rpcMock).not.toHaveBeenCalled()
  })
})

describe('useSellerAccounts', () => {
  it('loads accounts with role and owner flag scoped to the user', async () => {
    const select = vi.fn(() =>
      Promise.resolve({
        data: [
          {
            id: 'acc-1',
            seller_id: 'SEL-AB12CD34EF56A789',
            name: 'Shop A',
            owner_profile_id: 'user-1',
            seller_account_users: [{ role: 'owner' }],
          },
        ],
        error: null,
      }),
    )
    fromMock.mockReturnValue({
      select,
    })

    const { result } = renderHook(() => useSellerAccounts(), { wrapper: makeWrapper(base) })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(select).toHaveBeenCalledWith(
      'id, seller_id, name, owner_profile_id, seller_account_users(role)',
    )
    expect(result.current.data?.[0]).toMatchObject({
      id: 'acc-1',
      sellerId: 'SEL-AB12CD34EF56A789',
      name: 'Shop A',
      role: 'owner',
      isOwner: true,
      ownerProfileId: 'user-1',
    })
  })

  it('surfaces query errors', async () => {
    fromMock.mockReturnValue({
      select: () => Promise.resolve({ data: null, error: new Error('boom') }),
    })

    const { result } = renderHook(() => useSellerAccounts(), { wrapper: makeWrapper(base) })

    await waitFor(() => expect(result.current.isError).toBe(true))
  })
})

describe('useCreateSellerAccount', () => {
  it('inserts using the trusted session user id and trims the name', async () => {
    const single = vi.fn(() => Promise.resolve({ data: { id: 'acc-1' }, error: null }))
    const insert = vi.fn(() => ({ select: () => ({ single }) }))
    fromMock.mockReturnValue({
      select: () => Promise.resolve({ data: [], error: null }),
      insert,
    })

    const { result } = renderHook(() => useCreateSellerAccount(), { wrapper: makeWrapper(base) })

    result.current.mutate('  My Business  ')

    await waitFor(() =>
      expect(insert).toHaveBeenCalledWith({ owner_profile_id: 'user-1', name: 'My Business' }),
    )
  })

  it('propagates duplicate (23505) errors', async () => {
    const single = vi.fn(() =>
      Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate' } }),
    )
    const insert = vi.fn(() => ({ select: () => ({ single }) }))
    fromMock.mockReturnValue({
      select: () => Promise.resolve({ data: [], error: null }),
      insert,
    })

    const { result } = renderHook(() => useCreateSellerAccount(), { wrapper: makeWrapper(base) })

    result.current.mutate('My Business')

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect((result.current.error as { code?: string }).code).toBe('23505')
  })
})