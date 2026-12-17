import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PublicFulfillmentInfo } from './PublicFulfillmentInfo'

const state = vi.hoisted(() => ({
  methods: null as { delivery: boolean; collection: boolean } | null,
}))

vi.mock('../checkout/useCheckout', () => ({
  usePublicShopCheckoutInfo: () => ({
    data: state.methods
      ? {
          name: 'Corner Shop',
          slug: 'corner-shop',
          status: 'published',
          isExpired: false,
          fulfillmentMethods: state.methods,
        }
      : null,
    isLoading: false,
    isError: false,
  }),
}))

beforeEach(() => {
  state.methods = null
})

describe('PublicFulfillmentInfo', () => {
  it('shows both badges when the shop offers delivery and collection', () => {
    state.methods = { delivery: true, collection: true }
    render(<PublicFulfillmentInfo slug="corner-shop" />)

    expect(screen.getByText('Seller arranges delivery')).toBeInTheDocument()
    expect(screen.getByText('Collect from shop')).toBeInTheDocument()
  })

  it('shows only the configured method', () => {
    state.methods = { delivery: false, collection: true }
    render(<PublicFulfillmentInfo slug="corner-shop" />)

    expect(screen.queryByText('Seller arranges delivery')).not.toBeInTheDocument()
    expect(screen.getByText('Collect from shop')).toBeInTheDocument()
  })

  it('renders nothing when no fulfillment is configured or data is missing', () => {
    state.methods = { delivery: false, collection: false }
    const { container, rerender } = render(<PublicFulfillmentInfo slug="corner-shop" />)
    expect(container).toBeEmptyDOMElement()

    state.methods = null
    rerender(<PublicFulfillmentInfo slug="corner-shop" />)
    expect(container).toBeEmptyDOMElement()
  })
})
