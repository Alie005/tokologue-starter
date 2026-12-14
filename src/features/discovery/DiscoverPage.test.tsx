import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DiscoverPage } from './DiscoverPage'
import type { DiscoveryShop } from './useDiscovery'

const state = vi.hoisted(() => ({
  shops: [] as DiscoveryShop[],
  shopsTotalCount: 0,
  isLoading: false,
  isError: false,
  error: null as unknown,
  lastShopFilters: null as Record<string, unknown> | null,
}))

vi.mock('./useDiscovery', () => ({
  useDiscoveryShops: (filters: Record<string, unknown>) => {
    state.lastShopFilters = filters
    return {
      data: { shops: state.shops, totalCount: state.shopsTotalCount },
      isLoading: state.isLoading,
      isError: state.isError,
      error: state.error,
      refetch: vi.fn(),
      isFetching: false,
    }
  },
}))

const cornerShop: DiscoveryShop = {
  slug: 'corner-shop',
  name: 'Corner Shop',
  description: 'A neighborhood shop',
  status: 'published',
  publishedAt: '2026-12-01T00:00:00Z',
  productCount: 3,
  isExpired: false,
}

beforeEach(() => {
  state.shops = []
  state.shopsTotalCount = 0
  state.isLoading = false
  state.isError = false
  state.error = null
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
  it('renders published shops with visit links and product counts', () => {
    state.shops = [cornerShop]
    state.shopsTotalCount = 1

    renderPage('/discover?q=corner')

    expect(state.lastShopFilters).toMatchObject({
      search: 'corner',
      page: 0,
    })
    expect(screen.getByLabelText('Search shops')).toHaveValue('corner')
    expect(screen.getByRole('heading', { name: 'Corner Shop' })).toBeInTheDocument()
    expect(screen.getByText('3 products')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Visit shop' })).toHaveAttribute(
      'href',
      '/shop/corner-shop',
    )
  })

  it('has no global products tab or cross-shop product feed', () => {
    state.shops = [cornerShop]
    state.shopsTotalCount = 1

    renderPage('/discover')

    expect(screen.queryByRole('link', { name: 'Products' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Category')).not.toBeInTheDocument()
    expect(screen.queryByText('Canvas Tote')).not.toBeInTheDocument()
  })

  it('treats legacy ?tab=products links as shop browsing', () => {
    state.shops = [cornerShop]
    state.shopsTotalCount = 1

    renderPage('/discover?tab=products')

    expect(screen.getByRole('heading', { name: 'Corner Shop' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Visit shop' })).toHaveAttribute(
      'href',
      '/shop/corner-shop',
    )
  })

  it('shows an empty state when no published shops match', () => {
    renderPage('/discover?q=missing')

    expect(screen.getByText('No published shops match your search.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear search and filters' })).toBeInTheDocument()
  })

  it('shows an error state with retry', () => {
    state.isError = true
    state.error = new Error('Database unavailable')

    renderPage('/discover')

    expect(screen.getByRole('alert')).toHaveTextContent('Shops could not be loaded')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('collapses browse tools by default and opens them when a search is active', () => {
    renderPage('/discover')

    expect(screen.getByText('Browse tools').closest('details')?.open).toBe(false)
  })

  it('opens browse tools on load when the URL carries a search', () => {
    renderPage('/discover?q=corner')

    expect(screen.getByText('Browse tools').closest('details')?.open).toBe(true)
  })

  it('submits shop search into the URL', async () => {
    const user = userEvent.setup()
    state.shops = [cornerShop]
    state.shopsTotalCount = 1

    renderPage('/discover')

    await user.type(screen.getByLabelText('Search shops'), 'corner')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    expect(state.lastShopFilters).toMatchObject({ search: 'corner' })
  })
})
