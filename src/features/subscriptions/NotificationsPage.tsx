import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { useToast } from '../../components/feedback/toast-context'
import { useSellerAccounts } from '../shops/useSellerAccounts'
import { useSellerOrderCountsAll } from '../orders/useSellerOrders'
import type { NotificationFeedItem } from './billing'
import { useNotificationFeed } from './useNotifications'
import { useMarkNotificationRead } from './useSubscriptions'

function formatNotificationDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function NotificationItem({
  item,
  onMarkRead,
  markReadPending,
}: {
  item: NotificationFeedItem
  onMarkRead: (id: string) => void
  markReadPending: boolean
}) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-4">
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-semibold ${item.isResolved || item.isRead ? 'text-muted' : 'text-ink'}`}>
          {item.title}
          {!item.isRead && !item.isResolved ? (
            <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand-dark">
              NEW
            </span>
          ) : null}
        </p>
        <p className="mt-0.5 text-sm leading-6 text-muted">{item.body}</p>
        <p className="mt-1 text-xs text-muted">
          {item.shopName ? <span>{item.shopName} · </span> : null}
          {formatNotificationDate(item.isResolved && item.resolvedAt ? item.resolvedAt : item.createdAt)}
          {item.isResolved ? ' · Resolved' : ''}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {item.linkPath ? (
          <Link
            to={item.linkPath}
            className="inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-3.5 py-2 text-sm font-semibold text-ink hover:bg-canvas"
          >
            View
          </Link>
        ) : null}
        {!item.isRead ? (
          <Button variant="tertiary" isPending={markReadPending} onClick={() => onMarkRead(item.id)}>
            Mark read
          </Button>
        ) : null}
      </div>
    </li>
  )
}

export function NotificationsPage() {
  const toast = useToast()
  const { data: sellerAccounts = [] } = useSellerAccounts()
  const account = sellerAccounts[0] ?? null
  const accountId = account?.id ?? ''

  const feed = useNotificationFeed(accountId)
  const markRead = useMarkNotificationRead(accountId)
  const orderCounts = useSellerOrderCountsAll(null, Boolean(accountId))
  const [notifSection, setNotifSection] = useState<'active' | 'resolved' | null>(null)

  const items = feed.data ?? []
  const activeItems = items.filter((item) => !item.isResolved)
  const resolvedItems = items.filter((item) => item.isResolved)
  const pendingOrderCount = orderCounts.data?.pending ?? 0

  async function handleMarkRead(id: string) {
    try {
      await markRead.mutateAsync(id)
      toast.success('Marked as read.')
    } catch {
      toast.error('That notification could not be marked as read.')
    }
  }

  if (!account && !feed.isLoading) {
    return (
      <div className="max-w-3xl">
        <PageHeader title="Notifications" description="Everything that needs your attention across your shops." />
        <EmptyState title="No seller account yet" description="Create your seller account to see notifications." />
      </div>
    )
  }

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Notifications"
        description="Everything that needs your attention across your shops. Opening a notification does not resolve it — each item clears when the underlying order, issue or billing event is settled."
      />

      {feed.isError ? (
        <ErrorState
          title="Notifications could not be loaded"
          message="Your notifications could not be loaded right now."
          onRetry={() => void feed.refetch()}
        />
      ) : null}

      {pendingOrderCount > 0 ? (
        <section
          aria-label="Pending orders"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-5 shadow-soft"
        >
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <Bell size={18} aria-hidden="true" />
              {pendingOrderCount} pending {pendingOrderCount === 1 ? 'order' : 'orders'}
            </h2>
            <p className="mt-0.5 text-sm text-muted">Waiting for your review across all your shops.</p>
          </div>
          <Link
            to="/workspace/orders?status=pending"
            className="inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Review pending orders
          </Link>
        </section>
      ) : null}

      {/* Active notifications - collapsible, mutually exclusive with resolved */}
      <section
        aria-label="Active notifications"
        className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
      >
        <h2>
          <button
            type="button"
            aria-expanded={notifSection === 'active'}
            aria-controls="active-notifications-panel"
            onClick={() =>
              setNotifSection((current: 'active' | 'resolved' | null) => (current === 'active' ? null : 'active'))
            }
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left text-base font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Active notifications{activeItems.length > 0 ? ` (${activeItems.length})` : ''}
            <span
              className={`shrink-0 text-muted transition-transform ${notifSection === 'active' ? 'rotate-180' : ''}`}
              aria-hidden="true"
            >
              ▾
            </span>
          </button>
        </h2>
        <div id="active-notifications-panel" hidden={notifSection !== 'active'}>
          <div className="mt-3">
            {feed.isLoading ? (
              <p className="text-sm text-muted">Loading your notifications…</p>
            ) : activeItems.length === 0 ? (
              <p className="mt-2 text-sm text-muted">Nothing needs your attention right now.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line">
                {activeItems.map((item) => (
                  <NotificationItem
                    key={item.id}
                    item={item}
                    onMarkRead={(id) => void handleMarkRead(id)}
                    markReadPending={markRead.isPending}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Resolved notifications - collapsible, mutually exclusive with active */}
      <section
        aria-label="Resolved notifications"
        className="rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
      >
        <h2>
          <button
            type="button"
            aria-expanded={notifSection === 'resolved'}
            aria-controls="resolved-notifications-panel"
            onClick={() =>
              setNotifSection((current: 'active' | 'resolved' | null) => (current === 'resolved' ? null : 'resolved'))
            }
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left text-base font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Resolved notifications{resolvedItems.length > 0 ? ` (${resolvedItems.length})` : ''}
            <span
              className={`shrink-0 text-muted transition-transform ${notifSection === 'resolved' ? 'rotate-180' : ''}`}
              aria-hidden="true"
            >
              ▾
            </span>
          </button>
        </h2>
        <div id="resolved-notifications-panel" hidden={notifSection !== 'resolved'}>
          <div className="mt-3">
            {feed.isLoading ? (
              <p className="text-sm text-muted">Loading your notifications…</p>
            ) : resolvedItems.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No resolved notifications yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line">
                {resolvedItems.map((item) => (
                  <NotificationItem
                    key={item.id}
                    item={item}
                    onMarkRead={(id) => void handleMarkRead(id)}
                    markReadPending={markRead.isPending}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
