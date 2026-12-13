import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CartProvider } from './cartContext'
import { CartPage } from './CartPage'

const rpcState = vi.hoisted(() => ({
  productPriceMinor: 20000,
  variantRows: [] as Array<{ id: string; price_minor: number | null }>,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(async (fn: string) => {
      if (fn === 'get_public_product') {
        return { data: [{ product_id: 'product-1', price_minor: rpcState.productPriceMinor }], error: null }
      }
      if (fn === 'list_public_product_variants') {
        return { data: rpcState.variantRows, error: null }
      }
      return { data: null, error: null }
    }),
  },
  isSupabaseConfigured: true,
}))

const defaultItem = {
  lineId: 'product-1::base',
  productId: 'product-1',
  variantId: null,
  title: 'Canvas Tote',
  variantName: null,
  variantAttributes: {},
  unitPriceMinor: 20000,
  quantity: 2,
  imagePath: null,
}

function seedCart(items: unknown[]) {
  window.localStorage.setItem(
    'tokologue_cart_v1',
    JSON.stringify({
      version: 1,
      shopSlug: 'corner-shop',
      shopName: 'Corner Shop',
      updatedAt: '2026-12-12T00:00:00.000Z',
      items,
    }),
  )
}

beforeEach(() => {
  rpcState.productPriceMinor = 20000
  rpcState.variantRows = []
  seedCart([defaultItem])
})

function renderCart() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
    <CartProvider>
      <MemoryRouter initialEntries={['/cart']}>
        <Routes>
          <Route path="/cart" element={<CartPage />} />
        </Routes>
      </MemoryRouter>
    </CartProvider>
    </QueryClientProvider>,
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

  it('reconciles a published price change and prices quantity increases at the new price', async () => {
    rpcState.productPriceMinor = 40000
    const { unmount } = renderCart()

    expect(
      await screen.findByText(/Price changed: KES 200\.00 → KES 400\.00 each/),
    ).toBeInTheDocument()
    expect(screen.getAllByText('KES 800.00').length).toBeGreaterThan(0)

    const input = screen.getByLabelText(/Quantity for Canvas Tote/)
    fireEvent.change(input, { target: { value: '7' } })
    fireEvent.blur(input)

    expect(screen.getAllByText('KES 2,800.00').length).toBeGreaterThan(0)
    expect(screen.queryByText('KES 1,400.00')).not.toBeInTheDocument()

    unmount()
    renderCart()

    expect(
      await screen.findByText(/Price changed: KES 200\.00 → KES 400\.00 each/),
    ).toBeInTheDocument()
    expect(screen.getAllByText('KES 2,800.00').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: /Acknowledge new price/ }))

    await waitFor(() => {
      expect(screen.queryByText(/Price changed:/)).not.toBeInTheDocument()
    })
    expect(screen.getAllByText('KES 400.00 each').length).toBeGreaterThan(0)
    expect(screen.getAllByText('KES 2,800.00').length).toBeGreaterThan(0)
  })

  it('reconciles variant price changes using the variant price', async () => {
    seedCart([
      {
        ...defaultItem,
        lineId: 'product-1::variant-1',
        variantId: 'variant-1',
        variantName: 'Large',
        variantAttributes: { Size: 'Large' },
        unitPriceMinor: 15000,
        quantity: 1,
      },
    ])
    rpcState.productPriceMinor = 10000
    rpcState.variantRows = [{ id: 'variant-1', price_minor: 30000 }]

    renderCart()

    expect(
      await screen.findByText(/Price changed: KES 150\.00 → KES 300\.00 each/),
    ).toBeInTheDocument()
    expect(screen.getAllByText('KES 300.00').length).toBeGreaterThan(0)
  })
})
