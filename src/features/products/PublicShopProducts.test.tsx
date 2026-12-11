import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PublicShopProducts } from './PublicShopProducts'
import type { ProductListResult } from './types'

const state = vi.hoisted(() => ({
  catalogue: { products: [], totalCount: 0 } as ProductListResult,
  availability: [] as Array<{
    productId: string
    variantId: string | null
    isAvailable: boolean
    quantityOnHand: number | null
  }>,
  isLoading: false,
  isError: false,
  error: null as unknown,
}))

vi.mock('./useProducts', () => ({
  usePublicCatalogue: () => ({
    data: state.catalogue,
    isLoading: state.isLoading,
    isError: state.isError,
    error: state.error,
  }),
  useSignedImageUrls: (paths: string[]) => ({
    data: Object.fromEntries(paths.map((path) => [path, `https://example.test/${path}`])),
  }),
}))

vi.mock('./useCategories', () => ({
  usePlatformCategories: () => ({ data: [] }),
}))

vi.mock('./useInventory', () => ({
  usePublicAvailability: () => ({ data: state.availability }),
}))

beforeEach(() => {
  state.catalogue = { products: [], totalCount: 0 }
  state.availability = []
  state.isLoading = false
  state.isError = false
  state.error = null
})

describe('PublicShopProducts', () => {
  it('shows an empty state for a shop with no published products', () => {
    render(<MemoryRouter><PublicShopProducts slug="corner-shop" /></MemoryRouter>)
    expect(screen.getByText('This shop has no published products yet.')).toBeInTheDocument()
  })

  it('links products to their public detail pages and shows the lowest variant price', () => {
    state.catalogue = {
      totalCount: 1,
      products: [
        {
          id: 'product-1',
          shopId: 'shop-1',
          title: 'Canvas Tote',
          description: null,
          priceMinor: 150000,
          currency: 'KES',
          status: 'published',
          publishedAt: '2026-12-01T00:00:00Z',
          archivedAt: null,
          deletedAt: null,
          createdAt: '2026-11-30T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
          platformCategoryId: null,
          shopCategoryId: null,
          platformCategoryName: 'Bags',
          shopCategoryName: null,
          primaryImagePath: null,
          imageCount: 0,
          variantCount: 2,
          minVariantPriceMinor: 120000,
        },
      ],
    }
    render(<MemoryRouter><PublicShopProducts slug="corner-shop" /></MemoryRouter>)

    const link = screen.getByRole('link', { name: /Canvas Tote/ })
    expect(link).toHaveAttribute(
      'href',
      expect.stringContaining('/shop/corner-shop/products/product-1'),
    )
    expect(screen.getByText('From KES 1,200.00')).toBeInTheDocument()
    expect(screen.queryByText('Draft')).not.toBeInTheDocument()
  })

  it('shows out-of-stock only for tracked product-level availability', () => {
    state.catalogue = {
      totalCount: 1,
      products: [
        {
          id: 'product-1',
          shopId: 'shop-1',
          title: 'Canvas Tote',
          description: null,
          priceMinor: 150000,
          currency: 'KES',
          status: 'published',
          publishedAt: '2026-12-01T00:00:00Z',
          archivedAt: null,
          deletedAt: null,
          createdAt: '2026-11-30T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
          platformCategoryId: null,
          shopCategoryId: null,
          platformCategoryName: 'Bags',
          shopCategoryName: null,
          primaryImagePath: null,
          imageCount: 0,
          variantCount: 0,
          minVariantPriceMinor: null,
        },
      ],
    }
    state.availability = [
      { productId: 'product-1', variantId: null, isAvailable: false, quantityOnHand: null },
    ]
    render(<MemoryRouter><PublicShopProducts slug="corner-shop" /></MemoryRouter>)

    expect(screen.getByText('Out of stock')).toBeInTheDocument()
  })
})
