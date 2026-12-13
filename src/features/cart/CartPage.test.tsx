import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import { CartProvider } from './cartContext'
import { CartPage } from './CartPage'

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
  window.localStorage.setItem('tokologue_cart_v1', cartJson)
})

function renderCart() {
  return render(
    <CartProvider>
      <MemoryRouter initialEntries={['/cart']}>
        <Routes>
          <Route path="/cart" element={<CartPage />} />
        </Routes>
      </MemoryRouter>
    </CartProvider>,
  )
}

describe('CartPage quantity input', () => {
  it('commits a directly typed quantity on blur and updates totals', () => {
    renderCart()
    const input = screen.getByLabelText(/Quantity for Canvas Tote/)

    fireEvent.change(input, { target: { value: '3' } })
    fireEvent.blur(input)

    expect(screen.getByLabelText(/Quantity for Canvas Tote/)).toHaveValue(3)
    expect(screen.getAllByText('KES 600.00').length).toBeGreaterThan(0)
  })

  it('rejects zero and reverts to the previous quantity', () => {
    renderCart()
    const input = screen.getByLabelText(/Quantity for Canvas Tote/)

    fireEvent.change(input, { target: { value: '0' } })
    fireEvent.blur(input)

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number of 1 or more.')
    expect(screen.getByLabelText(/Quantity for Canvas Tote/)).toHaveValue(2)
  })

  it('rejects decimals and reverts to the previous quantity', () => {
    renderCart()
    const input = screen.getByLabelText(/Quantity for Canvas Tote/)

    fireEvent.change(input, { target: { value: '2.5' } })
    fireEvent.blur(input)

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number of 1 or more.')
    expect(screen.getByLabelText(/Quantity for Canvas Tote/)).toHaveValue(2)
  })

  it('allows quantities above the old 99 dropdown limit', () => {
    renderCart()
    const input = screen.getByLabelText(/Quantity for Canvas Tote/)

    fireEvent.change(input, { target: { value: '150' } })
    fireEvent.blur(input)

    expect(screen.getByLabelText(/Quantity for Canvas Tote/)).toHaveValue(150)
    expect(screen.getAllByText('KES 30,000.00').length).toBeGreaterThan(0)
  })
})
