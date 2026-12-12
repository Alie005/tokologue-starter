import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDiscoveryProducts, useDiscoveryShops } from './useDiscovery'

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

describe('useDiscoveryProducts', () => {
  it('calls the global discovery RPC and maps only customer-safe fields', async () => {
    rpcMock.mockResolvedValue({
      data: [{
        product_id: 'product-1',
        title: 'Canvas Tote',
        description: 'A sturdy tote',
        price_minor: '150000',
        currency: 'KES',
        published_at: '2026-12-01T00:00:00Z',
        created_at: '2026-11-30T00:00:00Z',
        platform_category_id: 'category-1',
        platform_category_name: 'Bags',
        primary_image_path: 'shop-1/product-1/image.jpg',
        image_count: '1',
        variant_count: '2',
        min_variant_price_minor: '120000',
        shop_slug: 'corner-shop',
        shop_name: 'Corner Shop',
        shop_is_expired: false,
        is_out_of_stock: false,
        quantity_on_hand: '4',
        total_count: '1',
        shop_id: 'must-not-be-returned',
        seller_account_id: 'must-not-be-returned',
      }],
      error: null,
    })

    const { result } = renderHook(
      () => useDiscoveryProducts({
        search: ' tote ',
        platformCategoryId: 'category-1',
        sort: 'price_asc',
        page: 1,
        pageSize: 24,
      }),
      { wrapper: Wrapper },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(rpcMock).toHaveBeenCalledWith('search_discovery_products', {
      p_search: 'tote',
      p_platform_category_id: 'category-1',
      p_sort: 'price_asc',
      p_limit: 24,
      p_offset: 24,
    })
    expect(result.current.data).toEqual({
      totalCount: 1,
      products: [{
        id: 'product-1',
        title: 'Canvas Tote',
        description: 'A sturdy tote',
        priceMinor: 150000,
        currency: 'KES',
        publishedAt: '2026-12-01T00:00:00Z',
        createdAt: '2026-11-30T00:00:00Z',
        platformCategoryId: 'category-1',
        platformCategoryName: 'Bags',
        primaryImagePath: 'shop-1/product-1/image.jpg',
        imageCount: 1,
        variantCount: 2,
        minVariantPriceMinor: 120000,
        shopSlug: 'corner-shop',
        shopName: 'Corner Shop',
        shopIsExpired: false,
        isOutOfStock: false,
        quantityOnHand: 4,
      }],
    })
  })

  it('surfaces discovery RPC errors', async () => {
    rpcMock.mockResolvedValue({
      data: null,
      error: { code: 'XX000', message: 'Database unavailable' },
    })

    const { result } = renderHook(() => useDiscoveryProducts(), { wrapper: Wrapper })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toEqual({
      code: 'XX000',
      message: 'Database unavailable',
    })
  })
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
})
