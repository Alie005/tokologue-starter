import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SellerOrdersPage } from './SellerOrdersPage'

interface RpcCall {
  fn: string
  args: Record<string, unknown>
}

const rpcState = vi.hoisted(() => ({
  listRows: [] as unknown[],
  countsRows: [] as unknown[],
  listError: null as { message: string } | null,
  holdList: false,
  calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      rpcState.calls.push({ fn, args })
      if (fn === 'list_seller_orders' || fn === 'list_seller_orders_all') {
        if (rpcState.holdList) {
          await new Promise(() => {})
        }
        if (rpcState.listError) return { data: null, error: rpcState.listError }
        return { data: rpcState.listRows, error: null }
      }
      if (fn === 'get_seller_order_counts' || fn === 'get_seller_order_counts_all') {
        return { data: rpcState.countsRows, error: null }
      }
      return { data: null, error: null }
    }),
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        neq: vi.fn(() => ({
          order: vi.fn(async () => ({
            data: [
              { id: 'shop-1', name: 'Corner Shop' },
              { id: 'shop-2', name: 'Second Shop' },
            ],
            error: null,
          })),
        })),
      })),
    })),
  },
  isSupabaseConfigured: true,
}))

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    order_id: 'order-1',
    order_reference: 'ORD-ABCDEF0123456789',
    shop_id: 'shop-1',
    shop_name: 'Corner Shop',
    customer_name: 'Jane Muthoni',
    customer_whatsapp: '+254712345678',
    fulfillment_method: 'collection',
    status: 'pending',
    subtotal_minor: 40000,
    delivery_fee_minor: 0,
    total_minor: 40000,
    item_count: 2,
    submitted_at: '2026-12-12T10:30:00.000Z',
    total_count: 1,
    ...overrides,
  }
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/workspace/shops/shop-1/orders']}>
        <Routes>
          <Route path="/workspace/shops/:shopId/orders" element={<SellerOrdersPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function renderSellerWidePage(initialEntry = '/workspace/orders') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/workspace/orders" element={<SellerOrdersPage />} />
          <Route path="/workspace/shops/:shopId/orders" element={<SellerOrdersPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function listCalls(): RpcCall[] {
  return rpcState.calls.filter((call) => call.fn === 'list_seller_orders')
}

beforeEach(() => {
  rpcState.listRows = []
  rpcState.countsRows = []
  rpcState.listError = null
  rpcState.holdList = false
  rpcState.calls = []
})

describe('SellerOrdersPage', () => {
  it('shows a loading state while orders load', () => {
    rpcState.holdList = true
    renderPage()
    expect(screen.getByRole('status', { name: /Loading orders/ })).toBeInTheDocument()
  })

  it('renders orders with a live pending indicator from counts', async () => {
    rpcState.listRows = [makeRow()]
    rpcState.countsRows = [
      { status: 'pending', order_count: 2 },
      { status: 'accepted', order_count: 1 },
    ]
    renderPage()

    expect(await screen.findByText('ORD-ABCDEF0123456789')).toBeInTheDocument()
    const summary = screen.getByRole('region', { name: 'Order summary' })
    expect(within(summary).getByText('Pending')).toBeInTheDocument()
    expect(within(summary).getByText('Pending').parentElement).toHaveTextContent('2')
    expect(screen.getByText('Jane Muthoni · 2 items')).toBeInTheDocument()
    expect(screen.getByText('WhatsApp +254712345678')).toBeInTheDocument()
    expect(screen.getByText('KES 400.00')).toBeInTheDocument()

    const link = screen.getByRole('link', { name: /ORD-ABCDEF0123456789/ })
    expect(link).toHaveAttribute('href', '/workspace/shops/shop-1/orders/order-1')
  })

  it('shows an empty state when the shop has no orders', async () => {
    renderPage()
    expect(await screen.findByText('No orders yet')).toBeInTheDocument()
  })

  it('shows an error state with retry when loading fails', async () => {
    rpcState.listError = { message: 'permission denied for function list_seller_orders' }
    renderPage()
    expect(await screen.findByText('Could not load orders')).toBeInTheDocument()
    expect(screen.getByText(/do not have permission/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
  })

  it('sends debounced search text to the list RPC', async () => {
    const user = userEvent.setup()
    rpcState.listRows = [makeRow()]
    renderPage()
    await screen.findByText('ORD-ABCDEF0123456789')

    await user.type(screen.getByLabelText(/Search orders/), 'ORD-XYZ')

    await waitFor(
      () => {
        expect(listCalls().some((call) => call.args.p_search === 'ORD-XYZ')).toBe(true)
      },
      { timeout: 3000 },
    )
    expect(listCalls().at(-1)?.args.p_shop_id).toBe('shop-1')
  })

  it('filters by status chip with counts from the counts RPC', async () => {
    const user = userEvent.setup()
    rpcState.listRows = [makeRow()]
    rpcState.countsRows = [{ status: 'accepted', order_count: 3 }]
    renderPage()
    await screen.findByText('ORD-ABCDEF0123456789')

    await user.click(screen.getByRole('button', { name: /Accepted \(3\)/ }))

    await waitFor(() => {
      expect(listCalls().some((call) => call.args.p_status === 'accepted')).toBe(true)
    })
  })

  it('paginates with server offsets', async () => {
    const user = userEvent.setup()
    rpcState.listRows = [makeRow({ total_count: 25 })]
    renderPage()
    await screen.findByText('ORD-ABCDEF0123456789')
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Next/ }))

    await waitFor(() => {
      expect(listCalls().some((call) => call.args.p_offset === 20)).toBe(true)
    })
  })

  it('seller-wide route aggregates across shops with shop name and WhatsApp on each card', async () => {
    rpcState.listRows = [
      makeRow(),
      makeRow({ order_id: 'order-2', order_reference: 'ORD-1111222233334444', shop_id: 'shop-2', shop_name: 'Second Shop' }),
    ]
    rpcState.countsRows = [{ status: 'pending', order_count: 5 }]
    renderSellerWidePage()

    expect(await screen.findByText('ORD-ABCDEF0123456789')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /ORD-1111222233334444/ })).toHaveTextContent('Second Shop')
    expect(screen.getAllByText('WhatsApp +254712345678')).toHaveLength(2)
    const summary = screen.getByRole('region', { name: 'Order summary' })
    expect(within(summary).getByText('Pending')).toBeInTheDocument()
    expect(within(summary).getByText('Pending').parentElement).toHaveTextContent('5')

    const allListCalls = rpcState.calls.filter((call) => call.fn === 'list_seller_orders_all')
    expect(allListCalls.length).toBeGreaterThan(0)
    expect(allListCalls[0]?.args.p_shop_id).toBeNull()
    expect(rpcState.calls.some((call) => call.fn === 'get_seller_order_counts_all')).toBe(true)

    const link = screen.getByRole('link', { name: /ORD-1111222233334444/ })
    expect(link).toHaveAttribute('href', '/workspace/shops/shop-2/orders/order-2')
  })

  it('seller-wide shop filter narrows via the server-side shop argument', async () => {
    const user = userEvent.setup()
    rpcState.listRows = [makeRow()]
    renderSellerWidePage()
    await screen.findByText('ORD-ABCDEF0123456789')

    await user.selectOptions(screen.getByLabelText(/Filter by shop/), 'shop-2')

    await waitFor(() => {
      expect(
        rpcState.calls.some(
          (call) => call.fn === 'list_seller_orders_all' && call.args.p_shop_id === 'shop-2',
        ),
      ).toBe(true)
    })
  })

  it('seller-wide route honours an initial ?shop= filter', async () => {
    rpcState.listRows = [makeRow({ shop_id: 'shop-2', shop_name: 'Second Shop' })]
    renderSellerWidePage('/workspace/orders?shop=shop-2')

    await screen.findByText('ORD-ABCDEF0123456789')

    expect(
      rpcState.calls.some(
        (call) => call.fn === 'list_seller_orders_all' && call.args.p_shop_id === 'shop-2',
      ),
    ).toBe(true)
  })
})
