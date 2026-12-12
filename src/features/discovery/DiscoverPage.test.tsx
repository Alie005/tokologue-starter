import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DiscoverPage } from './DiscoverPage'
import type { DiscoveryProduct, DiscoveryShop } from './useDiscovery'

const state = vi.hoisted(() => ({
  products: [] as DiscoveryProduct[],
  shops: [] as DiscoveryShop[],
  productsTotalCount: 0,
  shopsTotalCount: 0,
  isLoading: false,
  isError: false,
  error: null as unknown,
  lastProductFilters: null as Record<string, unknown> | null,
  lastShopFilters: null as Record<string, unknown> | null,
}))

vi.mock('./useDiscovery', () => ({
  useDiscoveryProducts: (filters: Record<string, unknown>) => {
    state.lastProductFilters = filters
    return {
      data: { products: state.products, totalCount: state.productsTotalCount },
      isLoading: state.isLoading,
      isError: state.isError,
      error: state.error,
      refetch: vi.fn(),
    }
  },
  useDiscoveryShops: (filters: Record<string, unknown>) => {
    state.lastShopFilters = filters
    return {
      data: { shops: state.shops, totalCount: state.shopsTotalCount },
      isLoading: state.isLoading,
      isError: state.isError,
      error: state.error,
      refetch: vi.fn(),
    }
  },
}))

vi.mock('../products/useProducts', () => ({
  useSignedImageUrls: (paths: string[]) => ({
    data: Object.fromEntries(paths.map((path) => [path, `https://example.test/${path}`])),
  }),
}))

vi.mock('../products/useCategories', () => ({
  usePlatformCategories: () => ({
    data: [{ id: 'category-1', name: 'Bags' }],
  }),
}))

const baseProduct: DiscoveryProduct = {
  id: 'product-1',
  title: 'Canvas Tote',
  description: null,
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
  quantityOnHand: null,
}

beforeEach(() => {
  state.products = []
  state.shops = []
  state.productsTotalCount = 0
  state.shopsTotalCount = 0
  state.isLoading = false
  state.isError = false
  state.error = null
  state.lastProductFilters = null
  state.lastShopFilters = null
})

function renderPage(path = '/discover') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <DiscoverPage />
    </MemoryRouter>,
  )
}

describe('DiscoverPage', () => {
  it('renders published products with shop links, prices and availability', () => {
    state.products = [
      baseProduct,
      {
        ...baseProduct,
        id: 'product-2',
        title: 'Ceramic Mug',
        minVariantPriceMinor: null,
        primaryImagePath: null,
        variantCount: 0,
        isOutOfStock: false,
        quantityOnHand: 4,
      },
      {
        ...baseProduct,
        id: 'product-3',
        title: 'Sold Out Hat',
        minVariantPriceMinor: null,
        primaryImagePath: null,
        variantCount: 0,
        isOutOfStock: true,
        quantityOnHand: 0,
      },
    ]
    state.productsTotalCount = 3

    renderPage('/discover?q=tote&category=category-1&sort=price_asc&page=0')

    expect(screen.getByLabelText('Search products and shops')).toHaveValue('tote')
    expect(state.lastProductFilters).toMatchObject({
      search: 'tote',
      platformCategoryId: 'category-1',
      sort: 'price_asc',
      page: 0,
      enabled: true,
    })
    expect(screen.getByRole('link', { name: /Canvas Tote/ })).toHaveAttribute(
      'href',
      '/shop/corner-shop/products/product-1',
    )
    expect(screen.getByText('From KES 1,200.00')).toBeInTheDocument()
    expect(screen.getByText('4 available')).toBeInTheDocument()
    expect(screen.getByText('Out of stock')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Corner Shop' })[0]).toHaveAttribute(
      'href',
      '/shop/corner-shop',
    )
  })

  it('renders published shops on the shops tab', () => {
    state.shops = [{
      slug: 'corner-shop',
      name: 'Corner Shop',
      description: 'A neighborhood shop',
      status: 'published',
      publishedAt: '2026-12-01T00:00:00Z',
      productCount: 3,
      isExpired: false,
    }]
    state.shopsTotalCount = 1

    renderPage('/discover?tab=shops&q=corner')

    expect(state.lastShopFilters).toMatchObject({
      search: 'corner',
      page: 0,
      enabled: true,
    })
    expect(screen.getByRole('heading', { name: 'Corner Shop' })).toBeInTheDocument()
    expect(screen.getByText('3 products')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Visit shop' })).toHaveAttribute(
      'href',
      '/shop/corner-shop',
    )
    expect(screen.queryByLabelText('Category')).not.toBeInTheDocument()
  })

  it('shows an empty state when discovery returns no published results', () => {
    renderPage('/discover?q=missing')

    expect(screen.getByText('No published products match your search.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear search and filters' })).toBeInTheDocument()
  })

  it('shows an error state with retry', () => {
    state.isError = true
    state.error = new Error('Database unavailable')

    renderPage('/discover')

    expect(screen.getByRole('alert')).toHaveTextContent('Products could not be loaded')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('preserves the shared search and product filters when switching tabs and back', async () => {
    const user = userEvent.setup()
    state.products = [baseProduct]
    state.productsTotalCount = 1
    state.shops = [{
      slug: 'corner-shop',
      name: 'Corner Shop',
      description: 'A neighborhood shop',
      status: 'published',
      publishedAt: '2026-12-01T00:00:00Z',
      productCount: 3,
      isExpired: false,
    }]
    state.shopsTotalCount = 1

    renderPage('/discover?q=tote&category=category-1&sort=price_asc')

    await user.click(screen.getByRole('link', { name: 'Shops' }))

    expect(state.lastShopFilters).toMatchObject({ search: 'tote', page: 0, enabled: true })
    expect(screen.getByLabelText('Search shops')).toHaveValue('tote')
    expect(screen.queryByLabelText('Category')).not.toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: 'Products' }))

    expect(state.lastProductFilters).toMatchObject({
      search: 'tote',
      platformCategoryId: 'category-1',
      sort: 'price_asc',
      page: 0,
      enabled: true,
    })
    expect(screen.getByLabelText('Search products and shops')).toHaveValue('tote')
    expect(screen.getByLabelText('Category')).toHaveValue('category-1')
  })

  it('collapses browse tools by default and opens them when filters are active', () => {
    renderPage('/discover')

    expect(screen.getByText('Browse tools').closest('details')?.open).toBe(false)
  })

  it('opens browse tools on load when the URL carries active filters', () => {
    renderPage('/discover?q=tote')

    expect(screen.getByText('Browse tools').closest('details')?.open).toBe(true)
  })
})
