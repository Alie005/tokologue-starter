import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/auth-context'
import { useCreateShop, type CreatedShop } from './useShops'

const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }))
vi.mock('../../lib/supabase', () => ({
  supabase: { from: fromMock },
}))

const signedInUser = { id: 'user-1' } as unknown as AuthContextValue['user']

const signedIn: AuthContextValue = {
  session: null,
  user: signedInUser,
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
})

describe('useCreateShop', () => {
  it('creates a draft under the selected account and uses the database-generated slug', async () => {
    const shop = {
      id: 'shop-1',
      seller_account_id: 'account-1',
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'draft',
    }
    const single = vi.fn(() => Promise.resolve({ data: shop, error: null }))
    const select = vi.fn(() => ({ single }))
    const insert = vi.fn(() => ({ select }))
    fromMock.mockReturnValue({ insert })

    const { result } = renderHook(() => useCreateShop(), { wrapper: makeWrapper(signedIn) })
    let createdShop: CreatedShop | undefined

    await act(async () => {
      createdShop = await result.current.mutateAsync({
        sellerAccountId: 'account-1',
        name: '  Corner Shop  ',
      })
    })

    expect(fromMock).toHaveBeenCalledWith('shops')
    expect(insert).toHaveBeenCalledWith({
      seller_account_id: 'account-1',
      name: 'Corner Shop',
      status: 'draft',
    })
    expect(select).toHaveBeenCalledWith('id, seller_account_id, name, slug, status')
    expect(createdShop).toEqual({
      id: 'shop-1',
      sellerAccountId: 'account-1',
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'draft',
    })
  })

  it('rejects unauthenticated creation before making a Supabase request', async () => {
    const { result } = renderHook(() => useCreateShop(), {
      wrapper: makeWrapper({ ...signedIn, user: null, status: 'signed-out' }),
    })

    await expect(
      act(async () => {
        await result.current.mutateAsync({ sellerAccountId: 'account-1', name: 'Corner Shop' })
      }),
    ).rejects.toThrow('You must be signed in to create a shop.')

    expect(fromMock).not.toHaveBeenCalled()
  })

  it('surfaces database errors', async () => {
    const databaseError = { code: '42501', message: 'permission denied' }
    const single = vi.fn(() => Promise.resolve({ data: null, error: databaseError }))
    const insert = vi.fn(() => ({ select: () => ({ single }) }))
    fromMock.mockReturnValue({ insert })

    const { result } = renderHook(() => useCreateShop(), { wrapper: makeWrapper(signedIn) })

    await act(async () => {
      await expect(
        result.current.mutateAsync({ sellerAccountId: 'account-1', name: 'Corner Shop' }),
      ).rejects.toEqual(databaseError)
    })

    await waitFor(() => expect(result.current.isError).toBe(true))
  })
})
