import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CartProvider } from '../cart/cartContext'
import { CheckoutPage } from './CheckoutPage'
import { OrderConfirmationPage } from '../orders/OrderConfirmationPage'

const rpcMock = vi.hoisted(() => vi.fn())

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
  rpcMock.mockReset()
  window.localStorage.setItem('tokologue_cart_v1', cartJson)
})

function renderCheckout() {
  return render(
    <CartProvider>
      <MemoryRouter initialEntries={['/checkout']}>
        <Routes>
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/order/confirmation" element={<OrderConfirmationPage />} />
          <Route path="/cart" element={<p>Cart page stub</p>} />
          <Route path="/discover" element={<p>Discover stub</p>} />
        </Routes>
      </MemoryRouter>
    </CartProvider>,
  )
}

describe('CheckoutPage submit flow', () => {
  it('shows the order confirmation with the reference after a successful order', async () => {
    const user = userEvent.setup()
    rpcMock.mockResolvedValue({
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
    rpcMock.mockResolvedValue({
      data: null,
      error: { message: 'Insufficient stock', code: 'P0001' },
    })
    renderCheckout()

    await user.type(screen.getByLabelText(/Full name/), 'Jane Muthoni')
    await user.type(screen.getByLabelText(/WhatsApp number/), '+254712345678')
    await user.click(screen.getByLabelText(/Collection/))

    await user.click(screen.getByRole('button', { name: /Place order/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/no longer available/)
    expect(screen.queryByText('Your order has been sent')).not.toBeInTheDocument()
    expect(window.localStorage.getItem('tokologue_cart_v1')).not.toBeNull()
  })

  it('shows the price-change acknowledgement when the backend reports PRICE_CHANGED', async () => {
    const user = userEvent.setup()
    rpcMock
      .mockResolvedValueOnce({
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
      })
      .mockResolvedValueOnce({
        data: [
          {
            order_id: 'order-2',
            order_reference: 'TOK-TEST-2',
            total_minor: 80000,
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

    expect(await screen.findByText(/Price updated: KES 200\.00 → KES 400\.00 each/)).toBeInTheDocument()
    const acknowledge = screen.getByLabelText(/I understand the prices changed/)
    expect(screen.getByRole('button', { name: /Place order/ })).toBeDisabled()

    await user.click(acknowledge)
    expect(screen.getByRole('button', { name: /Place order/ })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: /Place order/ }))

    await waitFor(() => {
      expect(screen.getByText('TOK-TEST-2')).toBeInTheDocument()
    })
    expect(rpcMock).toHaveBeenCalledTimes(2)
    const firstKey = rpcMock.mock.calls[0][1].p_idempotency_key
    const secondKey = rpcMock.mock.calls[1][1].p_idempotency_key
    expect(secondKey).toBe(firstKey)
    expect(rpcMock.mock.calls[1][1].p_price_acknowledged).toBe(true)
  })
})
