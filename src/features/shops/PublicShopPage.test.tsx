import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PublicShopPage } from './PublicShopPage'

const { shopState, usePublicShop } = vi.hoisted(() => ({
  shopState: {
    data: null as null | {
      name: string
      slug: string
      description: string | null
      socialLinks: Record<string, string>
      status?: 'published' | 'unlisted' | 'temporarily_closed'
      isExpired?: boolean
    },
    isLoading: false,
    isError: false,
  },
  usePublicShop: vi.fn(),
}))

vi.mock('./useShops', () => ({
  usePublicShop: (slug: string) => usePublicShop(slug),
}))

vi.mock('../products/useProducts', () => ({
  usePublicCatalogue: () => ({
    data: { products: [], totalCount: 0 },
    isLoading: false,
    isError: false,
    error: null,
  }),
  useSignedImageUrls: () => ({ data: {} }),
}))

vi.mock('../products/useCategories', () => ({
  usePlatformCategories: () => ({ data: [] }),
}))

vi.mock('../products/useInventory', () => ({
  usePublicAvailability: () => ({ data: [] }),
}))

vi.mock('../checkout/useCheckout', () => ({
  usePublicShopCheckoutInfo: () => ({ data: null, isLoading: false, isError: false }),
}))

beforeEach(() => {
  shopState.data = null
  shopState.isLoading = false
  shopState.isError = false
  usePublicShop.mockReset()
  usePublicShop.mockImplementation(() => shopState)
})

function renderPage(path = '/shop/corner-shop') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/shop/:slug" element={<PublicShopPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('PublicShopPage', () => {
  it('renders a published shop for direct route navigation', () => {
    shopState.data = {
      name: 'Corner Shop',
      slug: 'corner-shop',
      description: 'A neighborhood shop',
      socialLinks: {
        instagram: 'https://instagram.com/corner',
        website: 'javascript:alert(1)',
        facebook: 'https://facebook.com/corner',
        private_note: 'https://example.com/private',
      },
    }
    renderPage()

    expect(usePublicShop).toHaveBeenCalledWith('corner-shop')
    expect(screen.getByRole('heading', { name: 'Corner Shop' })).toBeInTheDocument()
    expect(screen.getAllByText('A neighborhood shop').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('button', { name: 'Copy shop URL' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Instagram' })).toHaveAttribute(
      'href',
      'https://instagram.com/corner',
    )
    expect(screen.getByRole('link', { name: 'Facebook' })).toHaveAttribute(
      'href',
      'https://facebook.com/corner',
    )
    expect(screen.queryByRole('link', { name: 'Website' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'private_note' })).not.toBeInTheDocument()
  })

  it('shows a safe not-found state for unpublished or unknown shops', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: 'Shop not found' })).toBeInTheDocument()
  })

  it('does not render a Draft shop on its public route', () => {
    renderPage('/shop/draft-shop')

    expect(usePublicShop).toHaveBeenCalledWith('draft-shop')
    expect(screen.getByRole('heading', { name: 'Shop not found' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Corner Shop' })).not.toBeInTheDocument()
  })

  it('shows a temporarily closed notice and hides contact actions', () => {
    shopState.data = {
      name: 'Corner Shop',
      slug: 'corner-shop',
      description: null,
      socialLinks: {
        instagram: 'https://instagram.com/corner',
      },
      status: 'temporarily_closed',
      isExpired: false,
    }
    renderPage()

    expect(screen.getByText('Temporarily closed')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('not accepting orders right now')
    expect(screen.queryByRole('link', { name: 'Instagram' })).not.toBeInTheDocument()
  })

    it('shows an expired notice and keeps the shop browseable', () => {
    shopState.data = {
      name: 'Corner Shop',
      slug: 'corner-shop',
      description: null,
      socialLinks: { instagram: 'https://instagram.com/corner' },
      status: 'published',
      isExpired: true,
    }
    renderPage()

    expect(screen.getByText('Not accepting orders')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'This shop is temporarily unavailable and cannot accept orders.',
    )
    expect(screen.queryByRole('link', { name: 'Instagram' })).not.toBeInTheDocument()
  })
it('copies the complete public URL', async () => {
    const user = userEvent.setup()
    shopState.data = {
      name: 'Corner Shop',
      slug: 'corner-shop',
      description: null,
      socialLinks: {},
    }
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Copy URL' }))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/shop/corner-shop'))
    expect(await screen.findByRole('status')).toHaveTextContent('Shop URL copied.')
  })

  it('shows a manual-copy fallback when clipboard access fails', async () => {
    const user = userEvent.setup()
    shopState.data = {
      name: 'Corner Shop',
      slug: 'corner-shop',
      description: null,
      socialLinks: {},
    }
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    })
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Copy URL' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Select the URL above to copy it manually.',
    )
  })

  it('uses the native share action when available', async () => {
    const user = userEvent.setup()
    shopState.data = {
      name: 'Corner Shop',
      slug: 'corner-shop',
      description: null,
      socialLinks: {},
    }
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: share,
    })
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Share' }))
    expect(share).toHaveBeenCalledWith({
      title: 'Corner Shop',
      url: expect.stringContaining('/shop/corner-shop'),
    })
  })

  it('keeps the public URL available as a manual fallback when native sharing is unavailable', () => {
    shopState.data = {
      name: 'Corner Shop',
      slug: 'corner-shop',
      description: null,
      socialLinks: {},
    }
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: undefined,
    })
    renderPage()

    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Public shop URL' })).toHaveValue(
      `${window.location.origin}/shop/corner-shop`,
    )
    expect(screen.getByRole('button', { name: 'Copy URL' })).toBeInTheDocument()
  })

  it('shows loading and database error states', () => {
    const { rerender } = renderPage()
    shopState.isLoading = true
    rerender(
      <MemoryRouter initialEntries={['/shop/corner-shop']}>
        <Routes>
          <Route path="/shop/:slug" element={<PublicShopPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Loading shop')

    shopState.isLoading = false
    shopState.isError = true
    rerender(
      <MemoryRouter initialEntries={['/shop/corner-shop']}>
        <Routes>
          <Route path="/shop/:slug" element={<PublicShopPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Shop unavailable' })).toBeInTheDocument()
  })
})
