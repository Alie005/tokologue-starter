import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/feedback/ToastProvider'
import { TrackingPage } from './TrackingPage'

const TOKEN = 'a'.repeat(64)

const rpcState = vi.hoisted(() => ({
  tracking: null as Record<string, unknown> | null,
  trackingError: null as { message: string } | null,
  calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      rpcState.calls.push({ fn, args })
      if (fn === 'get_tracking_order') {
        if (rpcState.trackingError) return { data: null, error: rpcState.trackingError }
        return { data: rpcState.tracking, error: null }
      }
      if (fn === 'submit_tracking_issue') {
        return { data: { received: true, duplicate: false }, error: null }
      }
      return { data: { status: 'completed' }, error: null }
    }),
  },
  isSupabaseConfigured: true,
}))

function makeTracking(overrides: Record<string, unknown> = {}) {
  return {
    order_reference: 'ORD-ABCDEF0123456789',
    shop_name: 'Corner Shop',
    shop_slug: 'corner-shop',
    customer_name: 'Jane Muthoni',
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
    can_confirm_receipt: false,
    can_request_cancellation: true,
    cancellation_pending: false,
    items: [
      {
        product_title: 'Canvas Tote',
        variant_name: 'Large',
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
    issue_reports: [],
    ...overrides,
  }
}

function renderTracking(token: string = TOKEN) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <ToastProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/track/${token}`]}>
          <Routes>
            <Route path="/track/:token" element={<TrackingPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ToastProvider>,
  )
}

function callsTo(fn: string) {
  return rpcState.calls.filter((call) => call.fn === fn)
}

beforeEach(() => {
  rpcState.tracking = makeTracking()
  rpcState.trackingError = null
  rpcState.calls = []
})

describe('TrackingPage', () => {
  it('renders the permitted order view for a valid link', async () => {
    renderTracking()
    expect(await screen.findByText('ORD-ABCDEF0123456789')).toBeInTheDocument()
    expect(screen.getByText('Canvas Tote')).toBeInTheDocument()
    expect(screen.getByText(/Qty 2 × KES 200\.00/)).toBeInTheDocument()
    expect(screen.getAllByText('KES 400.00').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Request cancellation/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Confirm receipt/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/\+254712345678/)).not.toBeInTheDocument()
  })

  it('shows a generic invalid state when the token resolves to nothing', async () => {
    rpcState.tracking = null
    renderTracking()
    expect(await screen.findByText("This tracking link isn't valid")).toBeInTheDocument()
    expect(screen.queryByText('ORD-ABCDEF0123456789')).not.toBeInTheDocument()
  })

  it('rejects malformed tokens without calling the backend', async () => {
    renderTracking('not-a-token')
    expect(await screen.findByText("This tracking link isn't valid")).toBeInTheDocument()
    expect(callsTo('get_tracking_order')).toHaveLength(0)
  })

  it('shows a retryable error state on network failure', async () => {
    rpcState.trackingError = { message: 'Failed to fetch' }
    renderTracking()
    expect(await screen.findByText('Could not load your order')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
  })

  it('confirms receipt only when eligible, through a dialog', async () => {
    const user = userEvent.setup()
    rpcState.tracking = makeTracking({
      status: 'ready_for_collection',
      can_confirm_receipt: true,
      can_request_cancellation: false,
    })
    renderTracking()
    await screen.findByText('Canvas Tote')

    await user.click(screen.getByRole('button', { name: /Confirm receipt/ }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm receipt' }))

    await waitFor(() => {
      expect(callsTo('confirm_tracking_receipt')).toHaveLength(1)
    })
    expect(callsTo('confirm_tracking_receipt')[0].args.p_token).toBe(TOKEN)
    expect(await screen.findByText('Receipt confirmed. Thank you!')).toBeInTheDocument()
  })

  it('requests cancellation with an optional reason, without cancelling directly', async () => {
    const user = userEvent.setup()
    renderTracking()
    await screen.findByText('Canvas Tote')

    await user.click(screen.getByRole('button', { name: /Request cancellation/ }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Reason/), 'I no longer need it')
    await user.click(within(dialog).getByRole('button', { name: 'Send cancellation request' }))

    await waitFor(() => {
      expect(callsTo('request_tracking_cancellation')).toHaveLength(1)
    })
    expect(callsTo('request_tracking_cancellation')[0].args).toMatchObject({
      p_token: TOKEN,
      p_reason: 'I no longer need it',
    })
  })

  it('submits an issue report with category and description', async () => {
    const user = userEvent.setup()
    renderTracking()
    await screen.findByText('Canvas Tote')

    await user.selectOptions(screen.getByLabelText(/Issue type/), 'damaged')
    await user.type(screen.getByLabelText(/Describe the issue/), 'The bag arrived torn.')
    await user.click(screen.getByRole('button', { name: /Send report to seller/ }))

    await waitFor(() => {
      expect(callsTo('submit_tracking_issue')).toHaveLength(1)
    })
    expect(callsTo('submit_tracking_issue')[0].args).toMatchObject({
      p_token: TOKEN,
      p_category: 'damaged',
      p_description: 'The bag arrived torn.',
    })
    expect(typeof callsTo('submit_tracking_issue')[0].args.p_submission_key).toBe('string')
    expect(await screen.findByText(/Issue report received/)).toBeInTheDocument()
  })

  it('shows prior issue reports and their status', async () => {
    rpcState.tracking = makeTracking({
      issue_reports: [
        {
          category: 'missing_items',
          description: 'One item was missing.',
          status: 'reviewed',
          resolution_note: null,
          created_at: '2026-12-12T12:00:00.000Z',
        },
      ],
    })
    renderTracking()
    expect(await screen.findByText('One item was missing.')).toBeInTheDocument()
    expect(screen.getByText(/Under review/)).toBeInTheDocument()
  })
})
