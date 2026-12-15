import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useToast } from '../../components/feedback/toast-context'
import { shopStatusDescriptions, shopStatusLabels } from '../../lib/copy'
import { getShopErrorMessage } from './shopErrors'
import { lifecycleActionsFor } from './shopLifecycle'
import {
  useDeleteShop,
  usePublishShop,
  useShop,
  useUpdateShopStatus,
  type ShopRecord,
  type ShopStatus,
} from './useShops'

type PendingAction =
  | { kind: 'publish' }
  | { kind: 'lifecycle'; status: ShopStatus }
  | { kind: 'delete' }
  | null

export function ShopVisibilityTab() {
  const { shopId = '' } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const shopQuery = useShop(shopId)
  const shop: ShopRecord | null = shopQuery.data ?? null

  const publishShop = usePublishShop()
  const updateShopStatus = useUpdateShopStatus()
  const deleteShop = useDeleteShop()

  const [pending, setPending] = useState<PendingAction>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [selectedStatus, setSelectedStatus] = useState<ShopStatus | null>(null)
  const [isPublishing, setIsPublishing] = useState(false)
  const publicationLock = useRef(false)

  if (shopQuery.isLoading) {
    return <p role="status" className="text-sm text-muted">Loading shop visibility…</p>
  }
  if (!shop) return null

  const isSuspended = shop.status === 'suspended'
  const actions = lifecycleActionsFor(shop.status)
  const isBusy = publishShop.isPending || updateShopStatus.isPending || deleteShop.isPending || isPublishing

  const closeDialog = () => {
    if (isBusy) return
    setPending(null)
    setActionError(null)
  }

  const runPublish = async () => {
    if (publicationLock.current || isPublishing || publishShop.isPending) return
    publicationLock.current = true
    setIsPublishing(true)
    setActionError(null)
    try {
      const publishedShop = await publishShop.mutateAsync({ shopId: shop.id })
      setPending(null)
      toast.success(`${publishedShop.name} is now published and publicly accessible.`)
      void shopQuery.refetch()
    } catch (error) {
      setActionError(getShopErrorMessage(error, 'publish'))
    } finally {
      publicationLock.current = false
      setIsPublishing(false)
    }
  }

  const runLifecycle = async (status: ShopStatus) => {
    setActionError(null)
    try {
      const updatedShop = await updateShopStatus.mutateAsync({ shopId: shop.id, status })
      setPending(null)
      setSelectedStatus(null)
      toast.success(`${updatedShop.name} is now ${shopStatusLabels[status]}.`)
      void shopQuery.refetch()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not change this shop status.')
    }
  }

  const runDelete = async () => {
    setActionError(null)
    try {
      await deleteShop.mutateAsync({ shopId: shop.id })
      setPending(null)
      toast.success(`${shop.name} was moved to Deleted. Its record is retained for audit.`)
      navigate('/workspace/shops', { replace: true })
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not delete this shop.')
    }
  }

  const dialogProps = () => {
    if (pending?.kind === 'publish') {
      return {
        title: `Publish ${shop.name}?`,
        description: 'Publishing makes this shop publicly accessible. The 28-day trial starts only when the first shop under this seller account is published and covers that shop. Its URL and first publication date will be preserved.',
        confirmLabel: isPublishing || publishShop.isPending ? 'Publishing…' : 'Publish shop',
        variant: 'primary' as const,
        onConfirm: () => void runPublish(),
      }
    }
    if (pending?.kind === 'lifecycle') {
      return {
        title: `${shopStatusLabels[pending.status]} ${shop.name}?`,
        description: `Change this shop from ${shopStatusLabels[shop.status]} to ${shopStatusLabels[pending.status]}? ${shopStatusDescriptions[pending.status]} Its URL and first publication date will be preserved.`,
        confirmLabel: updateShopStatus.isPending ? 'Saving…' : 'Confirm status change',
        variant: 'primary' as const,
        onConfirm: () => void runLifecycle(pending.status),
      }
    }
    return {
      title: `Delete ${shop.name}?`,
      description: 'Mark this shop as Deleted? It will disappear from your shop list and public lookup. Its database record will be retained for audit.',
      confirmLabel: deleteShop.isPending ? 'Deleting…' : 'Delete shop',
      variant: 'danger' as const,
      onConfirm: () => void runDelete(),
    }
  }

  const dialog = pending ? dialogProps() : null

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <section className="rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="visibility-heading">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="visibility-heading" className="text-lg font-semibold text-ink">Visibility</h2>
          <StatusBadge kind="shop" status={shop.status} />
        </div>
        <p className="mt-2 text-sm text-muted">{shopStatusDescriptions[shop.status]}</p>

        {isSuspended ? (
          <p className="mt-4 text-sm text-muted">Lifecycle changes are unavailable while this shop is suspended by moderation.</p>
        ) : (
          <>
            {shop.status === 'draft' ? (
              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => { setActionError(null); setPending({ kind: 'publish' }) }}
                  disabled={isBusy}
                  className="inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark disabled:opacity-60 sm:text-sm"
                >
                  Publish shop
                </button>
                <p className="mt-2 text-xs text-muted">Publishing makes this shop public. Your 28-day free trial starts when your first shop is published.</p>
              </div>
            ) : null}

            {actions.length > 0 ? (
              <fieldset className="mt-6">
                <legend className="text-sm font-semibold text-ink">Change visibility</legend>
                <div className="mt-3 space-y-2">
                  {actions.map((action) => (
                    <label
                      key={action.status}
                      className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition ${
                        selectedStatus === action.status ? 'border-brand bg-brand-soft/50' : 'border-line bg-white hover:bg-canvas'
                      }`}
                    >
                      <input
                        type="radio"
                        name="shop-visibility"
                        className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
                        checked={selectedStatus === action.status}
                        onChange={() => setSelectedStatus(action.status)}
                        disabled={isBusy}
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-ink">{action.label}</span>
                        <span className="mt-0.5 block text-xs leading-5 text-muted">{shopStatusDescriptions[action.status]}</span>
                      </span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={!selectedStatus || isBusy}
                  onClick={() => {
                    if (!selectedStatus) return
                    setActionError(null)
                    setPending({ kind: 'lifecycle', status: selectedStatus })
                  }}
                  className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 py-3 text-base font-semibold text-ink transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                >
                  Continue
                </button>
                {!selectedStatus ? (
                  <p className="mt-2 text-xs text-muted">Choose a visibility option first.</p>
                ) : null}
              </fieldset>
            ) : null}
          </>
        )}
      </section>

      {!isSuspended && shop.status !== 'deleted' ? (
        <section className="rounded-2xl border border-red-200 bg-white p-5 shadow-soft md:p-6" aria-labelledby="danger-zone-heading">
          <h2 id="danger-zone-heading" className="text-lg font-semibold text-red-800">Danger zone</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Deleting moves this shop to Deleted. It disappears from your shop list and public lookup; its record is retained for audit.
          </p>
          <button
            type="button"
            onClick={() => { setActionError(null); setPending({ kind: 'delete' }) }}
            disabled={isBusy}
            className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-red-300 bg-white px-4 py-3 text-base font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60 sm:text-sm"
          >
            Delete shop
          </button>
        </section>
      ) : null}

      {dialog ? (
        <ConfirmDialog
          open={pending !== null}
          title={dialog.title}
          description={dialog.description}
          confirmLabel={dialog.confirmLabel}
          variant={dialog.variant}
          isPending={isBusy}
          error={actionError}
          onConfirm={dialog.onConfirm}
          onCancel={closeDialog}
        />
      ) : null}
    </div>
  )
}
