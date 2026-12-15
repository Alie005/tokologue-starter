import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/feedback/ToastProvider'
import { SellerOrderDetailPage } from './SellerOrderDetailPage'

const rpcState = vi.hoisted(() => ({
  detail: null as Record<string, unknown> | null,
  detailError: null as { message: string } | null,
  mutationError: null as { message: string } | null,
  trackingStatus: null as Record<string, unknown> | null,
  calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      rpcState.calls.push({ fn, args })
      if (fn === 'get_seller_order_detail') {
        if (rpcState.detailError) return { data: null, error: rpcState.detailError }
        return { data: rpcState.detail, error: null }
      }
      if (fn === 'get_order_tracking_status') {
        return {
          data: rpcState.trackingStatus ?? {
            is_active: false,
            active_created_at: null,
            last_revoked_at: null,
            tokens_issued: 0,
          },
          error: null,
        }
      }
      if (fn === 'issue_order_tracking_token' || fn === 'reissue_order_tracking_token') {
        if (rpcState.mutationError) return { data: null, error: rpcState.mutationError }
        return { data: 'b'.repeat(64), error: null }
      }
      if (rpcState.mutationError) return { data: null, error: rpcState.mutationError }
      return { data: [{ status: 'accepted' }], error: null }
    }),
  },
  isSupabaseConfigured: true,
}))

function makeDetail(overrides: Record<string, unknown> = {}) {
  return {
    order_id: 'order-1',
    order_reference: 'ORD-ABCDEF0123456789',
    shop_id: 'shop-1',
    shop_name: 'Corner Shop',
    shop_slug: 'corner-shop',
    customer_name: 'Jane Muthoni',
    customer_whatsapp: '+254712345678',
    fulfillment_method: 'collection',
    delivery_details: null,
    subtotal_minor: 40000,
    delivery_fee_minor: 0,
    total_minor: 40000,
    status: 'pending',
    submitted_at: '2026-12-12T10:30:00.000Z',
    accepted_at: null,
    rejected_at: null,
    processing_at: null,
    ready_for_collection_at: null,
    out_for_delivery_at: null,
    completed_at: null,
    cancelled_at: null,
    cancellation_requested_at: null,
    cancellation_return_status: null,
    updated_at: '2026-12-12T10:30:00.000Z',
    items: [
      {
        order_item_id: 'item-1',
        product_id: 'product-1',
        variant_id: 'variant-1',
        product_title: 'Canvas Tote',
        variant_name: 'Large',
        variant_attributes: { Size: 'Large' },
        quantity: 2,
        unit_price_minor: 20000,
        currency: 'KES',
        line_total_minor: 40000,
      },
    ],
    history: [
      {
        previous_status: null,
        new_status: 'pending',
        actor_kind: 'system',
        note: null,
        created_at: '2026-12-12T10:30:00.000Z',
      },
    ],
    ...overrides,
  }
}

function renderDetail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <ToastProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/workspace/shops/shop-1/orders/order-1']}>
          <Routes>
            <Route
              path="/workspace/shops/:shopId/orders/:orderId"
              element={<SellerOrderDetailPage />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ToastProvider>,
  )
}

function mutationCalls(fn: string) {
  return rpcState.calls.filter((call) => call.fn === fn)
}

beforeEach(() => {
  rpcState.detail = makeDetail()
  rpcState.detailError = null
  rpcState.mutationError = null
  rpcState.trackingStatus = null
  rpcState.calls = []
})

describe('SellerOrderDetailPage', () => {
  it('renders immutable snapshots, history, totals, and the WhatsApp link', async () => {
    renderDetail()

    expect(await screen.findByText('Canvas Tote')).toBeInTheDocument()
    expect(screen.getByText(/Large · Large/)).toBeInTheDocument()
    expect(screen.getByText('2 × KES 200.00')).toBeInTheDocument()
    expect(screen.getByText('Not applicable')).toBeInTheDocument()
    expect(screen.getAllByText('KES 400.00').length).toBeGreaterThan(0)
    expect(screen.getByText('+254712345678')).toBeInTheDocument()
    expect(screen.getByText(/System/)).toBeInTheDocument()

    const whatsapp = screen.getByRole('link', { name: /Message on WhatsApp/ })
    expect(whatsapp.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/254712345678\?text=/)
    expect(whatsapp.getAttribute('href')).toContain(encodeURIComponent('ORD-ABCDEF0123456789'))
  })

  it('shows delivery fee as to-be-confirmed for delivery orders', async () => {
    rpcState.detail = makeDetail({
      fulfillment_method: 'delivery',
      delivery_details: { area: 'Nairobi CBD', notes: 'Call on arrival' },
    })
    renderDetail()
    expect(await screen.findByText('To be confirmed by seller')).toBeInTheDocument()
    expect(screen.getByText('Nairobi CBD')).toBeInTheDocument()
  })

  it('accepts a pending order through the confirmation dialog', async () => {
    const user = userEvent.setup()
    renderDetail()
    await screen.findByText('Canvas Tote')

    await user.click(screen.getByRole('button', { name: 'Accept order' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/Tracked stock for every item will be deducted/)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Accept order' }))

    await waitFor(() => {
      expect(mutationCalls('accept_order')).toHaveLength(1)
    })
    expect(mutationCalls('accept_order')[0].args.p_order_id).toBe('order-1')
    expect(await screen.findByText('Order accepted. Tracked stock deducted.')).toBeInTheDocument()
  })

  it('surfaces insufficient-stock errors from acceptance in the dialog', async () => {
    const user = userEvent.setup()
    rpcState.mutationError = {
      message:
        'Insufficient stock for Canvas Tote (Large): requested 2, available 1. The order was not accepted and no stock was deducted.',
    }
    renderDetail()
    await screen.findByText('Canvas Tote')

    await user.click(screen.getByRole('button', { name: 'Accept order' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Accept order' }))

    expect(await within(dialog).findByText(/Insufficient stock for Canvas Tote/)).toBeInTheDocument()
  })

  it('requires a reason before rejecting', async () => {
    const user = userEvent.setup()
    renderDetail()
    await screen.findByText('Canvas Tote')

    await user.click(screen.getByRole('button', { name: 'Reject order' }))
    let dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Reject order' }))

    expect(
      await within(dialog).findByText(/Add the reason in the note field/),
    ).toBeInTheDocument()
    expect(mutationCalls('reject_order')).toHaveLength(0)

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await user.type(screen.getByLabelText(/Note/), 'Seller is out of stock')
    await user.click(screen.getByRole('button', { name: 'Reject order' }))
    dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Reject order' }))

    await waitFor(() => {
      expect(mutationCalls('reject_order')).toHaveLength(1)
    })
    expect(mutationCalls('reject_order')[0].args).toMatchObject({
      p_order_id: 'order-1',
      p_reason: 'Seller is out of stock',
    })
  })

  it('offers fulfilment-correct actions for a processing delivery order', async () => {
    rpcState.detail = makeDetail({ status: 'processing', fulfillment_method: 'delivery' })
    renderDetail()
    await screen.findByText('Canvas Tote')

    expect(screen.getByRole('button', { name: 'Out for delivery' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ready for collection' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept order' })).not.toBeInTheDocument()
  })

  it('approves a cancellation request through the dialog', async () => {
    const user = userEvent.setup()
    rpcState.detail = makeDetail({
      status: 'cancellation_requested',
      cancellation_return_status: 'processing',
      cancellation_requested_at: '2026-12-12T11:00:00.000Z',
    })
    renderDetail()
    await screen.findByText('Canvas Tote')
    expect(screen.getByText(/customer has asked to cancel/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Approve cancellation request' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Approve cancellation request' }))

    await waitFor(() => {
      expect(mutationCalls('approve_order_cancellation')).toHaveLength(1)
    })
  })

  it('shows no actions for a completed order', async () => {
    rpcState.detail = makeDetail({ status: 'completed' })
    renderDetail()
    await screen.findByText('Canvas Tote')

    expect(screen.queryByRole('button', { name: /Accept order|Start processing|Mark completed|Cancel on behalf of customer/ })).not.toBeInTheDocument()
  })

  it('shows an error state when the order cannot be loaded', async () => {
    rpcState.detailError = { message: 'You do not have permission to manage orders for this shop.' }
    renderDetail()
    expect(await screen.findByText('Could not load this order')).toBeInTheDocument()
  })

  it('reissues the tracking link and shows the new link once', async () => {
    const user = userEvent.setup()
    rpcState.trackingStatus = {
      is_active: true,
      active_created_at: '2026-12-12T10:31:00.000Z',
      last_revoked_at: null,
      tokens_issued: 1,
    }
    renderDetail()
    await screen.findByText('Canvas Tote')
    expect(await screen.findByText(/An active link exists/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reissue tracking link' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/stop working immediately/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Reissue link' }))

    await waitFor(() => {
      expect(mutationCalls('reissue_order_tracking_token')).toHaveLength(1)
    })
    expect(await screen.findByText(new RegExp(`/track/${'b'.repeat(64)}`))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Copy link/ })).toBeInTheDocument()
  })

  it('generates a tracking link when none is active', async () => {
    const user = userEvent.setup()
    renderDetail()
    await screen.findByText('Canvas Tote')
    expect(await screen.findByText(/No active tracking link/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Generate tracking link' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Generate link' }))

    await waitFor(() => {
      expect(mutationCalls('issue_order_tracking_token')).toHaveLength(1)
    })
  })

  it('revokes the active tracking link through a confirmation dialog', async () => {
    const user = userEvent.setup()
    rpcState.trackingStatus = {
      is_active: true,
      active_created_at: '2026-12-12T10:31:00.000Z',
      last_revoked_at: null,
      tokens_issued: 2,
    }
    renderDetail()
    await screen.findByText('Canvas Tote')
    await screen.findByText(/An active link exists/)

    await user.click(screen.getByRole('button', { name: 'Revoke tracking link' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Revoke link' }))

    await waitFor(() => {
      expect(mutationCalls('revoke_order_tracking_token')).toHaveLength(1)
    })
  })

  it('shows customer issue reports and can mark one resolved', async () => {
    const user = userEvent.setup()
    rpcState.detail = makeDetail({
      issue_reports: [
        {
          id: 'report-1',
          category: 'damaged',
          description: 'The bag arrived torn.',
          status: 'open',
          resolution_note: null,
          handled_at: null,
          created_at: '2026-12-12T12:00:00.000Z',
          updated_at: '2026-12-12T12:00:00.000Z',
        },
      ],
    })
    renderDetail()
    await screen.findByText('The bag arrived torn.')
    expect(screen.getByText('Customer issue reports')).toBeInTheDocument()

    await user.type(
      screen.getByLabelText(/Seller note for/),
      'We will replace the torn bag today.',
    )
    await user.click(screen.getByRole('button', { name: 'Mark resolved' }))
    await waitFor(() => {
      expect(mutationCalls('set_order_issue_report_status')).toHaveLength(1)
    })
    expect(mutationCalls('set_order_issue_report_status')[0].args).toMatchObject({
      p_report_id: 'report-1',
      p_status: 'resolved',
      p_resolution_note: 'We will replace the torn bag today.',
    })
  })

  it('always shows the issue reports section with an empty state', async () => {
    renderDetail()
    await screen.findByText('Canvas Tote')

    expect(screen.getByText('Customer issue reports')).toBeInTheDocument()
    expect(screen.getByText(/No issue reports yet/)).toBeInTheDocument()
  })

  it('offers only approve/reject while cancellation is requested (no duplicate direct cancel)', async () => {
    rpcState.detail = makeDetail({ status: 'cancellation_requested' })
    renderDetail()
    await screen.findByText('Canvas Tote')

    expect(screen.getByRole('button', { name: 'Approve cancellation request' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reject cancellation request' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel on behalf of customer' })).not.toBeInTheDocument()
  })

  it('keeps the order Pending and refetches after a failed acceptance (insufficient stock)', async () => {
    const user = userEvent.setup()
    rpcState.mutationError = {
      message: 'Insufficient stock for "Canvas Tote": requested 2, available 1.',
    }
    renderDetail()
    await screen.findByText('Canvas Tote')
    const detailCallsBefore = mutationCalls('get_seller_order_detail').length

    await user.click(screen.getByRole('button', { name: 'Accept order' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Accept order' }))

    expect(await within(dialog).findByText(/Insufficient stock/)).toBeInTheDocument()
    await waitFor(() => {
      expect(mutationCalls('get_seller_order_detail').length).toBeGreaterThan(detailCallsBefore)
    })
    expect(mutationCalls('accept_order')).toHaveLength(1)
    // The dialog stays open with the error; the page itself still shows the
    // server-confirmed Pending state and the Accept action (no optimistic
    // Accepted state was applied).
    expect(screen.getAllByText('Pending').length).toBeGreaterThan(0)
    expect(screen.queryByText('Accepted')).not.toBeInTheDocument()
  })
})
