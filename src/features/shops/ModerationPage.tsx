import { useState } from 'react'
import { useAuth } from '../auth/auth-context'
import { errorClasses } from '../auth/styles'
import { useModerateShop, useModerationShops } from './useShops'

export function ModerationPage() {
  const { user } = useAuth()
  const isModerator = user?.app_metadata?.platform_role === 'platform_moderator'
  const shops = useModerationShops(isModerator)
  const moderate = useModerateShop()
  const [reason, setReason] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<{ shopId: string; action: 'suspend' | 'restore' } | null>(null)

  if (!isModerator) {
    return <main className="mx-auto max-w-3xl p-8"><p role="alert" className={errorClasses}>Platform moderator access is required.</p></main>
  }

  const runAction = async (shopId: string, action: 'suspend' | 'restore') => {
    setActionError(null)
    setNotice(null)
    try {
      await moderate.mutateAsync({ shopId, action, reason: reason.trim() || undefined })
      setPendingAction(null)
      setReason('')
      setNotice(action === 'suspend' ? 'Shop suspended.' : 'Shop restored to its prior status.')
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The moderation action failed.')
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-5 py-8">
      <a
        className="text-sm font-medium text-brand-dark underline"
        href={`${import.meta.env.BASE_URL}workspace`}
      >
        Back to seller workspace
      </a>
      <h1 className="mt-4 text-2xl font-semibold text-ink">Shop moderation</h1>
      <p className="mt-2 text-sm text-muted">
        Platform-only controls. Suspension hides a shop publicly and records its previous lifecycle
        state; restoration returns it to that state. Deleted shops are retained and cannot be restored.
      </p>
      <label className="mt-5 block text-sm font-medium text-ink" htmlFor="moderation-reason">
        Moderation reason (optional)
      </label>
      <textarea
        id="moderation-reason"
        className="mt-1 w-full rounded-xl border border-line p-3 text-sm"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        disabled={moderate.isPending}
      />

      {shops.isLoading ? <p role="status" className="mt-4 text-sm text-muted">Loading shops…</p> : null}
      {shops.isError ? <p role="alert" className={`mt-4 ${errorClasses}`}>{shops.error.message}</p> : null}
      {actionError ? <p role="alert" className={`mt-4 ${errorClasses}`}>{actionError}</p> : null}
      {notice ? <p role="status" className="mt-4 text-sm text-green-700">{notice}</p> : null}
      {shops.isSuccess && shops.data.length === 0 ? (
        <p className="mt-4 rounded-xl bg-canvas p-4 text-sm text-muted">No shops require moderation.</p>
      ) : null}
      {shops.data?.length ? (
        <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-white">
          {shops.data.map((shop) => (
            <li key={shop.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold text-ink">{shop.name}</p>
                <p className="mt-1 text-xs text-muted">
                  {shop.slug} · {shop.status}
                  {shop.deleted_at ? ` · Deleted ${new Date(shop.deleted_at).toLocaleString()}` : ''}
                </p>
              </div>
              {shop.status === 'suspended' ? (
                <button
                  type="button"
                  onClick={() => setPendingAction({ shopId: shop.id, action: 'restore' })}
                  disabled={moderate.isPending}
                  className="rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink disabled:opacity-60"
                >
                  Restore prior status
                </button>
              ) : shop.status !== 'deleted' ? (
                <button
                  type="button"
                  onClick={() => setPendingAction({ shopId: shop.id, action: 'suspend' })}
                  disabled={moderate.isPending}
                  className="rounded-xl bg-red-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  Suspend shop
                </button>
              ) : <span className="text-xs text-muted">Deletion is permanent</span>}
              {pendingAction?.shopId === shop.id ? (
                <div role="group" aria-label="Confirm moderation action" className="basis-full rounded-xl bg-canvas p-3">
                  <p className="text-sm text-muted">
                    Confirm {pendingAction.action === 'suspend' ? 'suspension' : 'restoration'} for {shop.name}?
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void runAction(pendingAction.shopId, pendingAction.action)}
                      disabled={moderate.isPending}
                      className="rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                    >
                      {moderate.isPending ? 'Saving…' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingAction(null)}
                      disabled={moderate.isPending}
                      className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink disabled:opacity-60"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </main>
  )
}
