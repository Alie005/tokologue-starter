import { render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/feedback/ToastProvider'
import type { NotificationFeedItem } from './billing'
import { NotificationsPage } from './NotificationsPage'

const markReadMutate = vi.fn()

const feedFixture: NotificationFeedItem[] = [
  {
    id: 'n1',
    kind: 'pending_order',
    title: 'New order awaiting review',
    body: 'Order ORD-1 from Alpha Shop is waiting for your review.',
    linkPath: '/workspace/shops/s1/orders/o1',
    shopId: 's1',
    shopName: 'Alpha Shop',
    orderId: 'o1',
    isRead: false,
    isResolved: false,
    resolvedAt: null,
    createdAt: '2026-01-02T10:00:00.000Z',
  },
  {
    id: 'n2',
    kind: 'cancellation_request',
    title: 'Order cancellation requested',
    body: 'Order ORD-2 from Beta Shop has requested cancellation.',
    linkPath: '/workspace/shops/s2/orders/o2',
    shopId: 's2',
    shopName: 'Beta Shop',
    orderId: 'o2',
    isRead: true,
    isResolved: false,
    resolvedAt: null,
    createdAt: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'n3',
    kind: 'payment_succeeded',
    title: 'Payment confirmed',
    body: 'Your M-Pesa payment was confirmed.',
    linkPath: '/workspace/billing',
    shopId: null,
    shopName: null,
    orderId: null,
    isRead: true,
    isResolved: true,
    resolvedAt: '2026-01-03T10:00:00.000Z',
    createdAt: '2026-01-03T09:00:00.000Z',
  },
]

vi.mock('../shops/useSellerAccounts', () => ({
  useSellerAccounts: () => ({
    isLoading: false,
    isError: false,
    data: [{ id: 'acc-1', name: 'Account' }],
  }),
}))

vi.mock('./useNotifications', () => ({
  useNotificationFeed: () => ({ isLoading: false, isError: false, data: feedFixture, refetch: vi.fn() }),
}))

vi.mock('./useSubscriptions', () => ({
  useMarkNotificationRead: () => ({ mutateAsync: markReadMutate, isPending: false }),
}))

vi.mock('../orders/useSellerOrders', () => ({
  useSellerOrderCountsAll: () => ({ data: { pending: 4 } }),
}))

function renderNotifications() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/workspace/notifications']}>
        <ToastProvider>
          <NotificationsPage />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('NotificationsPage', () => {
  it('groups active and resolved notifications with shop context and workflow links', async () => {
    const user = userEvent.setup()
    renderNotifications()

    const activeToggle = screen.getByRole('button', { name: /Active notifications/ })
    expect(activeToggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(activeToggle)
    expect(activeToggle).toHaveAttribute('aria-expanded', 'true')

    const active = screen.getByRole('region', { name: 'Active notifications' })
    expect(within(active).getByText('New order awaiting review')).toBeInTheDocument()
    expect(within(active).getAllByText(/Alpha Shop/).length).toBeGreaterThanOrEqual(1)
    expect(within(active).getByText('Order cancellation requested')).toBeInTheDocument()
    expect(within(active).queryByText('Payment confirmed')).not.toBeInTheDocument()

    const activeLinks = within(active).getAllByRole('link', { name: 'View' })
    expect(activeLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/workspace/shops/s1/orders/o1',
      '/workspace/shops/s2/orders/o2',
    ])

    const resolvedToggle = screen.getByRole('button', { name: /Resolved notifications/ })
    await user.click(resolvedToggle)
    expect(activeToggle).toHaveAttribute('aria-expanded', 'false')
    expect(resolvedToggle).toHaveAttribute('aria-expanded', 'true')
    const resolved = screen.getByRole('region', { name: 'Resolved notifications' })
    expect(within(resolved).getByText('Payment confirmed')).toBeInTheDocument()
    expect(within(resolved).getAllByText(/· Resolved/)).toHaveLength(1)
  })

  it('summarizes the authoritative pending-order count and links to the existing pending view', () => {
    renderNotifications()

    expect(screen.getByText(/4 pending orders/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Review pending orders' })).toHaveAttribute(
      'href',
      '/workspace/orders?status=pending',
    )
  })

  it('read-but-unresolved notifications remain in Active with a Mark read action only when unread', async () => {
    const user = userEvent.setup()
    renderNotifications()

    await user.click(screen.getByRole('button', { name: /Active notifications/ }))
    const active = screen.getByRole('region', { name: 'Active notifications' })
    // n2 is read but unresolved: still listed as active.
    expect(within(active).getByText('Order cancellation requested')).toBeInTheDocument()
    // Only the unread active item offers Mark read.
    expect(within(active).getAllByRole('button', { name: 'Mark read' })).toHaveLength(1)
  })
})
