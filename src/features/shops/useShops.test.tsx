import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/auth-context'
import {
  useCreateShop,
  useModerateShop,
  useModerationShops,
  usePublicShop,
  useShop,
  useShopBySlug,
  useShops,
  useUpdateShop,
  type ShopRecord,
} from './useShops'

const { fromMock, rpcMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
}))
vi.mock('../../lib/supabase', () => ({
  supabase: { from: fromMock, rpc: rpcMock },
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
  rpcMock.mockReset()
})

describe('usePublicShop', () => {
  it('calls the direct-link public RPC without authentication and maps approved fields only', async () => {
    rpcMock.mockResolvedValue({
      data: [{
        name: 'Corner Shop',
        slug: 'corner-shop',
        description: 'A neighborhood shop',
        social_links: { instagram: 'https://instagram.com/corner' },
        status: 'temporarily_closed',
        seller_account_id: 'must-not-be-returned',
      }],
      error: null,
    })

    const { result } = renderHook(() => usePublicShop('corner-shop'), {
      wrapper: makeWrapper({ ...signedIn, user: null, status: 'signed-out' }),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(rpcMock).toHaveBeenCalledWith('get_public_shop_by_slug', {
      p_slug: 'corner-shop',
    })
    expect(result.current.data).toEqual({
      name: 'Corner Shop',
      slug: 'corner-shop',
      description: 'A neighborhood shop',
      socialLinks: { instagram: 'https://instagram.com/corner' },
      status: 'temporarily_closed',
      isExpired: false,
    })
  })

  it('returns null for an unknown or unpublished slug', async () => {
    rpcMock.mockResolvedValue({ data: [], error: null })
    const { result } = renderHook(() => usePublicShop('missing-shop'), {
      wrapper: makeWrapper({ ...signedIn, user: null, status: 'signed-out' }),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toBeNull()
  })

  it('surfaces public RPC database errors', async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: 'XX000', message: 'Database unavailable' },
    })
    const { result } = renderHook(() => usePublicShop('corner-shop'), {
      wrapper: makeWrapper({ ...signedIn, user: null, status: 'signed-out' }),
    })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toEqual({
      code: 'XX000',
      message: 'Database unavailable',
    })
  })
})

describe('moderation hooks', () => {
  it('loads shop records only when the caller enables the moderator query', async () => {
    rpcMock.mockResolvedValue({
      data: [{
        id: 'shop-1',
        name: 'Corner Shop',
        slug: 'corner-shop',
        status: 'suspended',
        published_at: null,
        created_at: '2026-12-01T10:00:00Z',
        deleted_at: null,
      }],
      error: null,
    })

    const { result } = renderHook(() => useModerationShops(true), {
      wrapper: makeWrapper(signedIn),
    })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(rpcMock).toHaveBeenCalledWith('list_moderation_shops')
    expect(result.current.data?.[0]).toMatchObject({
      id: 'shop-1',
      status: 'suspended',
      slug: 'corner-shop',
    })
  })

  it('does not call moderator listing when it is disabled', () => {
    const { result } = renderHook(() => useModerationShops(false), {
      wrapper: makeWrapper(signedIn),
    })
    expect(result.current.isFetching).toBe(false)
    expect(rpcMock).not.toHaveBeenCalled()
  })

  it('calls the server moderation RPC with the explicit action and reason', async () => {
    rpcMock.mockResolvedValue({ data: null, error: null })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const invalidateQueries = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useModerateShop(), {
      wrapper: makeWrapperWithClient(signedIn, client),
    })

    await act(async () => {
      await result.current.mutateAsync({
        shopId: 'shop-1',
        action: 'suspend',
        reason: 'Policy review',
      })
    })

    expect(rpcMock).toHaveBeenCalledWith('moderate_shop', {
      p_shop_id: 'shop-1',
      p_action: 'suspend',
      p_reason: 'Policy review',
    })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['public-shop'] })
  })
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
    expect(select).toHaveBeenCalledWith('id, seller_account_id, name, slug, status, description, social_links, fulfillment_methods, published_at, deleted_at')
    expect(createdShop).toEqual({
      id: 'shop-1',
      sellerAccountId: 'account-1',
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'draft',
      description: null,
      socialLinks: {},
      fulfillmentMethods: { delivery: false, collection: false },
      publishedAt: null,
      deletedAt: null,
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
    expect(select).toHaveBeenCalledWith('id, seller_account_id, name, slug, status, description, social_links, fulfillment_methods, published_at, deleted_at')
    expect(eq).toHaveBeenCalledWith('id', 'shop-1')
    expect(result.current.data).toEqual({
      id: 'shop-1',
      sellerAccountId: 'account-1',
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'draft',
      description: 'A neighborhood shop',
      socialLinks: {},
      fulfillmentMethods: { delivery: false, collection: false },
      publishedAt: null,
      deletedAt: null,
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

describe('useShopBySlug', () => {
  it('scopes an exact slug lookup to the selected seller account', async () => {
    const shop = {
      id: 'shop-1',
      seller_account_id: 'account-2',
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'draft',
      description: 'A neighborhood shop',
    }
    const maybeSingle = vi.fn(() => Promise.resolve({ data: shop, error: null }))
    const eq = vi.fn()
    const query = { eq, maybeSingle }
    eq.mockReturnValue(query)
    const select = vi.fn(() => query)
    fromMock.mockReturnValue({ select })

    const { result } = renderHook(() => useShopBySlug('account-2', 'corner-shop'), {
      wrapper: makeWrapper(signedIn),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(fromMock).toHaveBeenCalledWith('shops')
    expect(select).toHaveBeenCalledWith('id, seller_account_id, name, slug, status, description, social_links, fulfillment_methods, published_at, deleted_at')
    expect(eq).toHaveBeenNthCalledWith(1, 'seller_account_id', 'account-2')
    expect(eq).toHaveBeenNthCalledWith(2, 'slug', 'corner-shop')
    expect(result.current.data).toMatchObject({
      id: 'shop-1',
      sellerAccountId: 'account-2',
      slug: 'corner-shop',
    })
  })

  it('returns no match when no accessible shop has the slug', async () => {
    const maybeSingle = vi.fn(() => Promise.resolve({ data: null, error: null }))
    const eq = vi.fn()
    const query = { eq, maybeSingle }
    eq.mockReturnValue(query)
    fromMock.mockReturnValue({ select: () => query })

    const { result } = renderHook(() => useShopBySlug('account-1', 'missing-shop'), {
      wrapper: makeWrapper(signedIn),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toBeNull()
  })

  it('does not request a shop without an authenticated user', () => {
    const { result } = renderHook(() => useShopBySlug('account-1', 'corner-shop'), {
      wrapper: makeWrapper({ ...signedIn, user: null, status: 'signed-out' }),
    })

    expect(result.current.isFetching).toBe(false)
    expect(fromMock).not.toHaveBeenCalled()
  })

  it('surfaces authentication and database errors from the lookup', async () => {
    const databaseError = { code: 'PGRST301', message: 'JWT expired', status: 401 }
    const maybeSingle = vi.fn(() => Promise.resolve({ data: null, error: databaseError }))
    const eq = vi.fn()
    const query = { eq, maybeSingle }
    eq.mockReturnValue(query)
    fromMock.mockReturnValue({ select: () => query })

    const { result } = renderHook(() => useShopBySlug('account-1', 'corner-shop'), {
      wrapper: makeWrapper(signedIn),
    })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toEqual(databaseError)
  })
})

describe('useShops', () => {
  it('loads shops scoped to the selected seller account and excludes deleted entries', async () => {
    const publishedShop = {
      id: 'shop-1',
      seller_account_id: 'account-2',
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'published',
      description: 'A neighborhood shop',
    }
    const draftShop = {
      id: 'shop-2',
      seller_account_id: 'account-2',
      name: 'Market',
      slug: 'market',
      status: 'draft',
      description: null,
    }
    const order = vi.fn(() => Promise.resolve({ data: [publishedShop, draftShop], error: null }))
    const neq = vi.fn(() => ({ order }))
    const eq = vi.fn(() => ({ neq }))
    const select = vi.fn(() => ({ eq }))
    fromMock.mockReturnValue({ select })

    const { result } = renderHook(() => useShops('account-2'), {
      wrapper: makeWrapper(signedIn),
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(fromMock).toHaveBeenCalledWith('shops')
    expect(select).toHaveBeenCalledWith(
      'id, seller_account_id, name, slug, status, description, social_links, fulfillment_methods, published_at, deleted_at',
    )
    expect(eq).toHaveBeenCalledWith('seller_account_id', 'account-2')
    expect(neq).toHaveBeenCalledWith('status', 'deleted')
    expect(order).toHaveBeenCalledWith('name', { ascending: true })
    expect(result.current.data).toEqual([
      {
        id: 'shop-1',
        sellerAccountId: 'account-2',
        name: 'Corner Shop',
        slug: 'corner-shop',
        status: 'published',
        description: 'A neighborhood shop',
        socialLinks: {},
        fulfillmentMethods: { delivery: false, collection: false },
        publishedAt: null,
        deletedAt: null,
      },
      {
        id: 'shop-2',
        sellerAccountId: 'account-2',
        name: 'Market',
        slug: 'market',
        status: 'draft',
        description: null,
        socialLinks: {},
        fulfillmentMethods: { delivery: false, collection: false },
        publishedAt: null,
        deletedAt: null,
      },
    ])
  })

  it('does not query shops for a signed-out user', () => {
    const { result } = renderHook(() => useShops('account-1'), {
      wrapper: makeWrapper({ ...signedIn, user: null, status: 'signed-out' }),
    })

    expect(result.current.isFetching).toBe(false)
    expect(fromMock).not.toHaveBeenCalled()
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
    expect(select).toHaveBeenCalledWith('id, seller_account_id, name, slug, status, description, social_links, fulfillment_methods, published_at, deleted_at')
    expect(updatedShopRecord).toMatchObject({
      id: 'shop-1',
      sellerAccountId: 'account-1',
      name: 'New Name',
      slug: 'corner-shop',
      status: 'draft',
      description: null,
      socialLinks: {},
      publishedAt: null,
      deletedAt: null,
    })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['shop', 'user-1', 'shop-1'] })
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['shop-by-slug', 'user-1', 'account-1', 'corner-shop'],
    })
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
