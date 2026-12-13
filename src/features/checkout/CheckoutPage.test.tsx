import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CartProvider } from '../cart/cartContext'
import { CheckoutPage } from './CheckoutPage'
import { OrderConfirmationPage } from '../orders/OrderConfirmationPage'

const rpcMock = vi.hoisted(() => vi.fn())
const rpcState = vi.hoisted(() => ({
  createOrderResponses: [] as Array<{ data: unknown; error: unknown }>,
  productPriceMinor: 20000,
  variantRows: [] as Array<{ id: string; price_minor: number | null }>,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: { rpc: rpcMock },
  isSupabaseConfigured: true,
}))

vi.mock('./useCheckout', () => ({
  usePublicShopCheckoutInfo: () => ({
    data: {
      name: 'Corner Shop',
      slug: 'corner-shop',
      status: 'published',
      isExpired: false,
      fulfillmentMethods: { delivery: true, collection: true },
    },
    isLoading: false,
    isError: false,
  }),
}))

const cartJson = JSON.stringify({
  version: 1,
  shopSlug: 'corner-shop',
  shopName: 'Corner Shop',
  updatedAt: '2026-12-12T00:00:00.000Z',
  items: [
    {
      lineId: 'product-1::base',
      productId: 'product-1',
      variantId: null,
      title: 'Canvas Tote',
      variantName: null,
      variantAttributes: {},
      unitPriceMinor: 20000,
      quantity: 2,
      imagePath: null,
    },
  ],
})

beforeEach(() => {
  rpcState.createOrderResponses = []
  rpcState.productPriceMinor = 20000
  rpcState.variantRows = []
  rpcMock.mockReset()
  rpcMock.mockImplementation(async (fn: string) => {
    if (fn === 'get_public_product') {
      return { data: [{ product_id: 'product-1', price_minor: rpcState.productPriceMinor }], error: null }
    }
    if (fn === 'list_public_product_variants') {
      return { data: rpcState.variantRows, error: null }
    }
    return rpcState.createOrderResponses.shift() ?? { data: null, error: { message: 'unexpected create_order call' } }
  })
  window.localStorage.setItem('tokologue_cart_v1', cartJson)
})

function renderCheckout() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
    <CartProvider>
      <MemoryRouter initialEntries={['/checkout']}>
        <Routes>
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/order/confirmation" element={<OrderConfirmationPage />} />
          <Route path="/cart" element={<p>Cart page stub</p>} />
          <Route path="/discover" element={<p>Discover stub</p>} />
        </Routes>
      </MemoryRouter>
    </CartProvider>
    </QueryClientProvider>,
  )
}

describe('CheckoutPage submit flow', () => {
  it('shows the order confirmation with the reference after a successful order', async () => {
    const user = userEvent.setup()
    rpcState.createOrderResponses.push({
      data: [
        {
          order_id: 'order-1',
          order_reference: 'TOK-TEST-1',
          total_minor: 40000,
          status: 'pending',
        },
      ],
      error: null,
    })
    renderCheckout()

    await user.type(screen.getByLabelText(/Full name/), 'Jane Muthoni')
    await user.type(screen.getByLabelText(/WhatsApp number/), '+254712345678')
    await user.click(screen.getByLabelText(/Collection/))

    await user.click(screen.getByRole('button', { name: /Place order/ }))

    await waitFor(() => {
      expect(screen.getByText('Your order has been sent')).toBeInTheDocument()
    })
    expect(screen.getByText('TOK-TEST-1')).toBeInTheDocument()
    expect(window.localStorage.getItem('tokologue_cart_v1')).toBeNull()
  })

  it('keeps the cart and stays on checkout when order creation fails', async () => {
    const user = userEvent.setup()
    rpcState.createOrderResponses.push({
      data: null,
      error: {
        message: 'Insufficient stock',
        code: 'P0001',
        details: JSON.stringify({
          product_id: 'product-1',
          variant_id: null,
          requested_quantity: 2,
          available_quantity: 0,
        }),
      },
    })
    renderCheckout()

    await user.type(screen.getByLabelText(/Full name/), 'Jane Muthoni')
    await user.type(screen.getByLabelText(/WhatsApp number/), '+254712345678')
    await user.click(screen.getByLabelText(/Collection/))

    await user.click(screen.getByRole('button', { name: /Place order/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /cannot fulfill 2 × Canvas Tote.*Only 0 available\. Please reduce the quantity or contact the seller\./,
    )
    expect(screen.queryByText('Your order has been sent')).not.toBeInTheDocument()
    expect(window.localStorage.getItem('tokologue_cart_v1')).not.toBeNull()
  })

  it('shows the price-change acknowledgement when the backend reports PRICE_CHANGED', async () => {
    const user = userEvent.setup()
    rpcState.createOrderResponses.push(
      {
        data: null,
        error: {
          message: 'PRICE_CHANGED',
          code: 'P0001',
          details: JSON.stringify([
            {
              product_id: 'product-1',
              variant_id: null,
              expected_unit_price_minor: 20000,
              actual_unit_price_minor: 40000,
            },
          ]),
        },
      },
      {
        data: [
          {
            order_id: 'order-2',
            order_reference: 'TOK-TEST-2',
            total_minor: 80000,
            status: 'pending',
          },
        ],
        error: null,
      },
    )
    renderCheckout()

    await user.type(screen.getByLabelText(/Full name/), 'Jane Muthoni')
    await user.type(screen.getByLabelText(/WhatsApp number/), '+254712345678')
    await user.click(screen.getByLabelText(/Collection/))

    await user.click(screen.getByRole('button', { name: /Place order/ }))

    expect(await screen.findByText(/Price updated: KES 200\.00 → KES 400\.00 each/)).toBeInTheDocument()
    const acknowledge = screen.getByLabelText(/I understand the prices changed/)
    expect(screen.getByRole('button', { name: /Place order/ })).toBeDisabled()

    await user.click(acknowledge)
    expect(screen.getByRole('button', { name: /Place order/ })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: /Place order/ }))

    await waitFor(() => {
      expect(screen.getByText('TOK-TEST-2')).toBeInTheDocument()
    })
    const createCalls = rpcMock.mock.calls.filter((call) => call[0] === 'create_order')
    expect(createCalls).toHaveLength(2)
    const firstKey = createCalls[0][1].p_idempotency_key
    const secondKey = createCalls[1][1].p_idempotency_key
    expect(secondKey).toBe(firstKey)
    expect(createCalls[1][1].p_price_acknowledged).toBe(true)
  })

  it('requires acknowledgement of a reconciled price change before submission', async () => {
    const user = userEvent.setup()
    rpcState.productPriceMinor = 40000
    rpcState.createOrderResponses.push({
      data: [
        {
          order_id: 'order-3',
          order_reference: 'TOK-TEST-3',
          total_minor: 80000,
          status: 'pending',
        },
      ],
      error: null,
    })
    renderCheckout()

    expect(
      await screen.findByText(/Price updated: KES 200\.00 → KES 400\.00 each/),
    ).toBeInTheDocument()
    expect(screen.getAllByText('KES 800.00').length).toBeGreaterThan(0)

    await user.type(screen.getByLabelText(/Full name/), 'Jane Muthoni')
    await user.type(screen.getByLabelText(/WhatsApp number/), '+254712345678')
    await user.click(screen.getByLabelText(/Collection/))

    const placeOrder = screen.getByRole('button', { name: /Place order/ })
    expect(placeOrder).toBeDisabled()

    await user.click(screen.getByLabelText(/I understand the prices changed/))
    expect(screen.getByRole('button', { name: /Place order/ })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: /Place order/ }))

    await waitFor(() => {
      expect(screen.getByText('TOK-TEST-3')).toBeInTheDocument()
    })
    const createCalls = rpcMock.mock.calls.filter((call) => call[0] === 'create_order')
    expect(createCalls).toHaveLength(1)
    expect(createCalls[0][1].p_items[0].expected_unit_price_minor).toBe(40000)
    expect(createCalls[0][1].p_price_acknowledged).toBe(true)
  })
})
