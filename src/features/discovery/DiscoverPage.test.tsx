import { render, screen, waitFor, within } from '@testing-library/react'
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
  fulfillmentMethods: null as { delivery: boolean; collection: boolean } | null,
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

vi.mock('../checkout/useCheckout', () => ({
  usePublicShopCheckoutInfo: () => ({
    data: state.fulfillmentMethods ? { fulfillmentMethods: state.fulfillmentMethods } : undefined,
  }),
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
  state.fulfillmentMethods = null
})

function renderPage(path = '/discover') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <DiscoverPage />
    </MemoryRouter>,
  )
}

describe('DiscoverPage', () => {
  it('renders published shops with visit links without product counts', () => {
    state.shops = [cornerShop]
    state.shopsTotalCount = 1

    renderPage('/discover?q=corner')

    expect(state.lastShopFilters).toMatchObject({ search: 'corner', pageSize: 20 })
    expect(screen.getByLabelText('Search shops')).toHaveValue('corner')
    expect(screen.queryByText('Browse tools')).not.toBeInTheDocument()
    expect(document.querySelector('details')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Corner Shop' })).toBeInTheDocument()
    expect(screen.queryByText('3 products')).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Fulfillment methods' })).not.toBeInTheDocument()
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

  it('shows fulfilment methods from the public shop configuration', () => {
    state.shops = [cornerShop]
    state.shopsTotalCount = 1
    state.fulfillmentMethods = { collection: true, delivery: true }

    renderPage('/discover')

    expect(screen.getByText('Collection')).toBeInTheDocument()
    expect(screen.getByText('Delivery')).toBeInTheDocument()
  })

  it('paginates sorted results and resets to the first page after searching', async () => {
    const user = userEvent.setup()
    state.shops = Array.from({ length: 25 }, (_, index) => ({
      ...cornerShop,
      slug: `shop-${index + 1}`,
      name: `Shop ${String(index + 1).padStart(2, '0')}`,
    }))
    state.shopsTotalCount = state.shops.length

    renderPage('/discover')

    const results = within(screen.getByRole('region', { name: 'Shop results and pagination' }))
    await user.click(results.getByRole('button', { name: 'Next' }))
    expect(results.getByText('Page 2 of 2')).toBeInTheDocument()
    expect(results.getByRole('heading', { name: 'Shop 25' })).toBeInTheDocument()

    await user.type(screen.getByRole('searchbox', { name: 'Search shops' }), 'new search')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(results.getByText('Page 1 of 2')).toBeInTheDocument())
    expect(state.lastShopFilters).toMatchObject({ search: 'new search', pageSize: 20 })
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
