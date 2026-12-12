import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/auth-context'
import { usePublishShop, type ShopRecord } from './useShops'

const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }))
vi.mock('../../lib/supabase', () => ({
  supabase: { from: fromMock },
}))

const signedIn: AuthContextValue = {
  session: null,
  user: { id: 'user-1' } as unknown as AuthContextValue['user'],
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

const draftShop = {
  id: 'shop-1',
  seller_account_id: 'account-1',
  name: 'Corner Shop',
  slug: 'corner-shop',
  status: 'draft',
  description: 'A neighborhood shop',
}

function makeUpdateBuilder(response: { data: unknown; error: unknown }) {
  const maybeSingle = vi.fn(() => Promise.resolve(response))
  const select = vi.fn(() => ({ maybeSingle }))
  const statusEq = vi.fn(() => ({ select }))
  const idEq = vi.fn(() => ({ eq: statusEq }))
  const update = vi.fn(() => ({ eq: idEq }))

  return { builder: { update }, update, idEq, statusEq, maybeSingle }
}

function makeReadBuilder(response: { data: unknown; error: unknown }) {
  const maybeSingle = vi.fn(() => Promise.resolve(response))
  const idEq = vi.fn(() => ({ maybeSingle }))
  const select = vi.fn(() => ({ eq: idEq }))

  return { builder: { select }, select, idEq }
}

beforeEach(() => {
  fromMock.mockReset()
})

describe('usePublishShop', () => {
  it('publishes only a draft and preserves its stable slug', async () => {
    const publishedShop = { ...draftShop, status: 'published' }
    const updateQuery = makeUpdateBuilder({ data: publishedShop, error: null })
    fromMock.mockReturnValue({ update: updateQuery.update })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const invalidateQueries = vi.spyOn(client, 'invalidateQueries')

    const { result } = renderHook(() => usePublishShop(), {
      wrapper: makeWrapperWithClient(signedIn, client),
    })
    let resultShop: ShopRecord | undefined

    await act(async () => {
      resultShop = await result.current.mutateAsync({ shopId: 'shop-1' })
    })

    expect(fromMock).toHaveBeenCalledWith('shops')
    expect(updateQuery.update).toHaveBeenCalledWith({ status: 'published' })
    expect(updateQuery.idEq).toHaveBeenCalledWith('id', 'shop-1')
    expect(updateQuery.statusEq).toHaveBeenCalledWith('status', 'draft')
    expect(resultShop).toEqual({
      id: 'shop-1',
      sellerAccountId: 'account-1',
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'published',
      description: 'A neighborhood shop',
      socialLinks: {},
      fulfillmentMethods: { delivery: false, collection: false },
      publishedAt: null,
      deletedAt: null,
    })
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['seller-trial-status', 'user-1', 'account-1'],
    })
  })

  it('returns an already-published shop after a concurrent or repeated attempt', async () => {
    const publishedShop = { ...draftShop, status: 'published' }
    const updateQuery = makeUpdateBuilder({ data: null, error: null })
    const currentQuery = makeReadBuilder({ data: publishedShop, error: null })
    fromMock
      .mockReturnValueOnce({ update: updateQuery.update })
      .mockReturnValueOnce({ select: currentQuery.select })

    const { result } = renderHook(() => usePublishShop(), { wrapper: makeWrapper(signedIn) })
    let resultShop: ShopRecord | undefined

    await act(async () => {
      resultShop = await result.current.mutateAsync({ shopId: 'shop-1' })
    })

    expect(updateQuery.statusEq).toHaveBeenCalledWith('status', 'draft')
    expect(currentQuery.idEq).toHaveBeenCalledWith('id', 'shop-1')
    expect(resultShop).toMatchObject({
      status: 'published',
      slug: 'corner-shop',
    })
  })

  it('surfaces RLS failures for unauthorized publication attempts', async () => {
    const permissionError = { code: '42501', message: 'row-level security policy violation' }
    const updateQuery = makeUpdateBuilder({ data: null, error: permissionError })
    fromMock.mockReturnValue({ update: updateQuery.update })

    const { result } = renderHook(() => usePublishShop(), { wrapper: makeWrapper(signedIn) })

    await act(async () => {
      await expect(result.current.mutateAsync({ shopId: 'other-account-shop' })).rejects.toEqual(
        permissionError,
      )
    })

    expect(fromMock).toHaveBeenCalledTimes(1)
  })

  it('rejects publication without authentication before making a Supabase request', async () => {
    const { result } = renderHook(() => usePublishShop(), {
      wrapper: makeWrapper({ ...signedIn, user: null, status: 'signed-out' }),
    })

    await expect(
      act(async () => {
        await result.current.mutateAsync({ shopId: 'shop-1' })
      }),
    ).rejects.toThrow('You must be signed in to publish a shop.')

    expect(fromMock).not.toHaveBeenCalled()
  })

  it('does not publish a shop that is no longer a draft', async () => {
    const unlistedShop = { ...draftShop, status: 'unlisted' }
    const updateQuery = makeUpdateBuilder({ data: null, error: null })
    const currentQuery = makeReadBuilder({ data: unlistedShop, error: null })
    fromMock
      .mockReturnValueOnce({ update: updateQuery.update })
      .mockReturnValueOnce({ select: currentQuery.select })

    const { result } = renderHook(() => usePublishShop(), { wrapper: makeWrapper(signedIn) })

    await act(async () => {
      await expect(result.current.mutateAsync({ shopId: 'shop-1' })).rejects.toThrow(
        'This shop is no longer a draft.',
      )
    })
  })
})
