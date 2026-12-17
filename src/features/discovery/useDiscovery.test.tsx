import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDiscoveryShops } from './useDiscovery'

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }))

vi.mock('../../lib/supabase', () => ({
  supabase: { rpc: rpcMock },
}))

function Wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => {
  rpcMock.mockReset()
})

describe('useDiscoveryShops', () => {
  it('calls the published-shop discovery RPC and maps counts', async () => {
    rpcMock.mockResolvedValue({
      data: [{
        slug: 'corner-shop',
        name: 'Corner Shop',
        description: 'A neighborhood shop',
        status: 'published',
        published_at: '2026-12-01T00:00:00Z',
        product_count: '3',
        is_expired: true,
        total_count: '1',
        seller_account_id: 'must-not-be-returned',
      }],
      error: null,
    })

    const { result } = renderHook(
      () => useDiscoveryShops({ search: ' corner ', page: 0, pageSize: 12 }),
      { wrapper: Wrapper },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(rpcMock).toHaveBeenCalledWith('list_discovery_shops', {
      p_search: 'corner',
      p_limit: 12,
      p_offset: 0,
    })
    expect(result.current.data).toEqual({
      totalCount: 1,
      shops: [{
        slug: 'corner-shop',
        name: 'Corner Shop',
        description: 'A neighborhood shop',
        status: 'published',
        publishedAt: '2026-12-01T00:00:00Z',
        productCount: 3,
        isExpired: true,
      }],
    })
  })

  it('loads all matching RPC pages and sorts shop names case-insensitively', async () => {
    const firstBatch = [
      {
        slug: 'zulu-shop', name: 'Zulu Shop', description: null, status: 'published',
        published_at: null, product_count: '0', is_expired: false, total_count: '3',
      },
      {
        slug: 'bravo-shop', name: 'bravo Shop', description: null, status: 'published',
        published_at: null, product_count: '1', is_expired: false, total_count: '3',
      },
    ]
    const secondBatch = [{
      slug: 'alpha-shop', name: 'Alpha Shop', description: null, status: 'published',
      published_at: null, product_count: '2', is_expired: false, total_count: '3',
    }]
    rpcMock.mockImplementation(async (_functionName: string, args: { p_offset: number }) => ({
      data: args.p_offset === 0 ? firstBatch : secondBatch,
      error: null,
    }))

    const { result } = renderHook(() => useDiscoveryShops({ pageSize: 2 }), { wrapper: Wrapper })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(rpcMock).toHaveBeenCalledTimes(2)
    expect(result.current.data?.shops.map((shop) => shop.name)).toEqual([
      'Alpha Shop',
      'bravo Shop',
      'Zulu Shop',
    ])
  })

  it('surfaces discovery RPC errors', async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: 'XX000', message: 'Database unavailable' },
    })

    const { result } = renderHook(() => useDiscoveryShops(), { wrapper: Wrapper })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toEqual({
      code: 'XX000',
      message: 'Database unavailable',
    })
  })
})
