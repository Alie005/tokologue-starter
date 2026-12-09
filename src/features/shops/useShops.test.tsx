import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/auth-context'
import { useCreateShop, useShop, useUpdateShop, type ShopRecord } from './useShops'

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
  return makeWrapperWithClient(value, new QueryClient({ defaultOptions: { queries: { retry: false } } }))
}

function makeWrapperWithClient(value: AuthContextValue, client: QueryClient) {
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
      description: null,
    }
    const single = vi.fn(() => Promise.resolve({ data: shop, error: null }))
    const select = vi.fn(() => ({ single }))
    const insert = vi.fn(() => ({ select }))
    fromMock.mockReturnValue({ insert })

    const { result } = renderHook(() => useCreateShop(), { wrapper: makeWrapper(signedIn) })
    let createdShop: ShopRecord | undefined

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
    expect(select).toHaveBeenCalledWith('id, seller_account_id, name, slug, status, description')
    expect(createdShop).toEqual({
      id: 'shop-1',
      sellerAccountId: 'account-1',
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'draft',
      description: null,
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

describe('useShop', () => {
  it('loads one shop through the authenticated client using its ID', async () => {
    const shop = {
      id: 'shop-1',
      seller_account_id: 'account-1',
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'draft',
      description: 'A neighborhood shop',
    }
    const maybeSingle = vi.fn(() => Promise.resolve({ data: shop, error: null }))
    const eq = vi.fn(() => ({ maybeSingle }))
    const select = vi.fn(() => ({ eq }))
    fromMock.mockReturnValue({ select })

    const { result } = renderHook(() => useShop('shop-1'), { wrapper: makeWrapper(signedIn) })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(fromMock).toHaveBeenCalledWith('shops')
    expect(select).toHaveBeenCalledWith('id, seller_account_id, name, slug, status, description')
    expect(eq).toHaveBeenCalledWith('id', 'shop-1')
    expect(result.current.data).toEqual({
      id: 'shop-1',
      sellerAccountId: 'account-1',
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'draft',
      description: 'A neighborhood shop',
    })
  })

  it('reports an unavailable or unauthorized shop when RLS returns no row', async () => {
    const maybeSingle = vi.fn(() => Promise.resolve({ data: null, error: null }))
    const eq = vi.fn(() => ({ maybeSingle }))
    fromMock.mockReturnValue({ select: () => ({ eq }) })

    const { result } = renderHook(() => useShop('private-shop'), { wrapper: makeWrapper(signedIn) })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect((result.current.error as Error).message).toContain('do not have permission')
  })
})

describe('useUpdateShop', () => {
  it('updates only editable fields and invalidates shop data using the returned identity', async () => {
    const updatedShop = {
      id: 'shop-1',
      seller_account_id: 'account-1',
      name: 'New Name',
      slug: 'corner-shop',
      status: 'draft',
      description: null,
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const invalidateQueries = vi.spyOn(client, 'invalidateQueries')
    const single = vi.fn(() => Promise.resolve({ data: updatedShop, error: null }))
    const select = vi.fn(() => ({ single }))
    const eq = vi.fn(() => ({ select }))
    const update = vi.fn(() => ({ eq }))
    fromMock.mockReturnValue({ update })

    const { result } = renderHook(() => useUpdateShop(), {
      wrapper: makeWrapperWithClient(signedIn, client),
    })
    let updatedShopRecord: ShopRecord | undefined

    await act(async () => {
      updatedShopRecord = await result.current.mutateAsync({
        shopId: 'shop-1',
        name: '  New Name  ',
        description: '',
      })
    })

    expect(update).toHaveBeenCalledWith({ name: 'New Name', description: null })
    expect(eq).toHaveBeenCalledWith('id', 'shop-1')
    expect(select).toHaveBeenCalledWith('id, seller_account_id, name, slug, status, description')
    expect(updatedShopRecord).toMatchObject({
      id: 'shop-1',
      sellerAccountId: 'account-1',
      name: 'New Name',
      slug: 'corner-shop',
      description: null,
    })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['shop', 'user-1', 'shop-1'] })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['shops', 'account-1'] })
  })

  it('surfaces RLS permission errors without changing ownership or slug fields', async () => {
    const permissionError = { code: '42501', message: 'row-level security policy violation' }
    const single = vi.fn(() => Promise.resolve({ data: null, error: permissionError }))
    const update = vi.fn(() => ({ eq: () => ({ select: () => ({ single }) }) }))
    fromMock.mockReturnValue({ update })

    const { result } = renderHook(() => useUpdateShop(), { wrapper: makeWrapper(signedIn) })

    await act(async () => {
      await expect(
        result.current.mutateAsync({
          shopId: 'shop-from-another-account',
          name: 'Unauthorized',
          description: null,
        }),
      ).rejects.toEqual(permissionError)
    })

    expect(update).toHaveBeenCalledWith({ name: 'Unauthorized', description: null })
  })

  it('rejects unauthenticated updates before making a Supabase request', async () => {
    const { result } = renderHook(() => useUpdateShop(), {
      wrapper: makeWrapper({ ...signedIn, user: null, status: 'signed-out' }),
    })

    await expect(
      act(async () => {
        await result.current.mutateAsync({ shopId: 'shop-1', name: 'New Name', description: null })
      }),
    ).rejects.toThrow('You must be signed in to edit a shop.')

    expect(fromMock).not.toHaveBeenCalled()
  })
})
