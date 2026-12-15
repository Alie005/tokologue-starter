import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CartProvider } from '../cart/cartContext'
import { PublicProductPage } from './PublicProductPage'
import type { PublicProduct, PublicProductImage, PublicProductVariant } from './types'

const state = vi.hoisted(() => ({
  product: null as PublicProduct | null,
  images: [] as PublicProductImage[],
  variants: [] as PublicProductVariant[],
  isLoading: false,
  isError: false,
  error: null as unknown,
}))

vi.mock('./useProducts', () => ({
  usePublicProduct: () => ({
    data: state.product,
    isLoading: state.isLoading,
    isError: state.isError,
    error: state.error,
  }),
  usePublicProductImages: () => ({ data: state.images, isError: false, error: null }),
  usePublicProductVariants: () => ({ data: state.variants, isLoading: false, isError: false, error: null }),
  usePublicCatalogue: () => ({ data: { products: [], totalCount: 0 }, isLoading: false, isError: false, error: null }),
  useSignedImageUrls: (paths: string[]) => ({
    data: Object.fromEntries(paths.map((path) => [path, `https://example.test/${path}`])),
  }),
}))

vi.mock('../shops/useShops', () => ({
  usePublicShop: () => ({ data: null, isLoading: false, isError: false, refetch: vi.fn() }),
}))

const product: PublicProduct = {
  id: 'product-1',
  shopSlug: 'corner-shop',
  title: 'Canvas Tote',
  description: 'A sturdy everyday tote.',
  priceMinor: 150000,
  currency: 'KES',
  publishedAt: '2026-12-01T00:00:00Z',
  createdAt: '2026-11-30T00:00:00Z',
  platformCategoryId: null,
  platformCategoryName: 'Bags',
  shopCategoryId: null,
  shopCategoryName: 'Carry',
}

beforeEach(() => {
  state.product = null
  state.images = []
  state.variants = []
  state.isLoading = false
  state.isError = false
  state.error = null
})

function renderPage(entry: string | { pathname: string; state: unknown } = '/shop/corner-shop/products/product-1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <CartProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/shop/:slug/products/:productId" element={<PublicProductPage />} />
          </Routes>
        </MemoryRouter>
      </CartProvider>
    </QueryClientProvider>,
  )
}

describe('PublicProductPage', () => {
  it('renders a published product with variants and a price override', () => {
    state.product = product
    state.images = [
      {
        id: 'image-1',
        storagePath: 'shop-1/product-1/image-1.jpg',
        mimeType: 'image/jpeg',
        width: 800,
        height: 600,
        sortOrder: 0,
        isPrimary: true,
        altText: null,
      },
    ]
    state.variants = [
      {
        id: 'variant-1',
        name: 'Large / Red',
        sku: null,
        attributes: { Size: 'Large', Colour: 'Red' },
        priceMinor: 180000,
        currency: 'KES',
        sortOrder: 0,
      },
      {
        id: 'variant-2',
        name: 'Small / Blue',
        sku: null,
        attributes: { Size: 'Small', Colour: 'Blue' },
        priceMinor: null,
        currency: 'KES',
        sortOrder: 1,
      },
    ]
    renderPage()

    expect(screen.getByRole('heading', { name: 'Canvas Tote' })).toBeInTheDocument()
    expect(screen.getByText('Bags · Carry')).toBeInTheDocument()
    expect(screen.getAllByText('KES 1,500.00')).toHaveLength(2)
    expect(screen.getByText('Size: Large · Colour: Red')).toBeInTheDocument()
    expect(screen.getByText('KES 1,800.00')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Back to shop/ })).toHaveAttribute(
      'href',
      expect.stringContaining('/shop/corner-shop'),
    )
  })

  it('shows a not-found state when the product is unavailable', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: 'Product not found' })).toBeInTheDocument()
  })

  it('shows a loading state', () => {
    state.isLoading = true
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Loading product')
  })

  it('links back to discovery when the product was opened from discovery', () => {
    state.product = product
    renderPage({
      pathname: '/shop/corner-shop/products/product-1',
      state: { fromDiscovery: '/discover?q=tote&category=category-1' },
    })

    expect(screen.getByRole('link', { name: /Back to discovery/ })).toHaveAttribute(
      'href',
      '/discover?q=tote&category=category-1',
    )
    expect(screen.queryByRole('link', { name: /Back to shop/ })).not.toBeInTheDocument()
  })

  it('falls back to the shop link for direct product links', () => {
    state.product = product
    renderPage()

    expect(screen.getByRole('link', { name: /Back to shop/ })).toHaveAttribute(
      'href',
      '/shop/corner-shop',
    )
  })

  it('shows a placeholder instead of a broken image when the main photo fails to load', () => {
    state.product = product
    state.images = [
      {
        id: 'image-1',
        storagePath: 'shop-1/product-1/image-1.jpg',
        mimeType: 'image/jpeg',
        width: 800,
        height: 600,
        sortOrder: 0,
        isPrimary: true,
        altText: null,
      },
    ]
    renderPage()

    fireEvent.error(screen.getByAltText('Canvas Tote'))

    expect(screen.getByText('No photo available')).toBeInTheDocument()
    expect(screen.queryByAltText('Canvas Tote')).not.toBeInTheDocument()
  })

  it('shows no gallery thumbnails for a single-image product', () => {
    state.product = product
    state.images = [
      {
        id: 'image-1',
        storagePath: 'shop-1/product-1/image-1.jpg',
        mimeType: 'image/jpeg',
        width: 800,
        height: 600,
        sortOrder: 0,
        isPrimary: true,
        altText: null,
      },
    ]
    renderPage()

    expect(screen.queryByRole('button', { name: /View image/ })).not.toBeInTheDocument()
  })

  it('shows a placeholder when the product has no images', () => {
    state.product = product
    state.images = []
    renderPage()

    expect(screen.getByText('No photo available')).toBeInTheDocument()
  })

  it('exposes the stable product URL with copy feedback', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
    state.product = product
    renderPage()

    const input = screen.getByLabelText('Public product URL') as HTMLInputElement
    expect(input.value).toContain('/shop/corner-shop/products/product-1')

    await user.click(screen.getByRole('button', { name: 'Copy URL' }))
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/shop/corner-shop/products/product-1'))
    })
    expect(await screen.findByText('Product URL copied.')).toBeInTheDocument()
  })
})
