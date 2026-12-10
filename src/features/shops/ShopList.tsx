import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Store } from 'lucide-react'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import { getShopErrorMessage } from './shopErrors'
import { buildPublicShopUrl } from './publicShopUrl'
import type { SellerAccount } from './useSellerAccounts'
import { ShopEditForm } from './ShopEditForm'
import {
  useDeleteShop,
  usePublishShop,
  useShops,
  useUpdateShopStatus,
  type ShopRecord,
  type ShopStatus,
} from './useShops'

interface ShopListProps {
  sellerAccounts: SellerAccount[]
  selectedAccountId?: string
  onSelectedAccountChange?: (accountId: string) => void
}

const statusLabels: Record<ShopStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  unlisted: 'Unlisted',
  temporarily_closed: 'Temporarily closed',
  suspended: 'Suspended',
  deleted: 'Deleted',
}

const statusClasses: Record<ShopStatus, string> = {
  draft: 'bg-amber-50 text-amber-800',
  published: 'bg-emerald-50 text-emerald-800',
  unlisted: 'bg-slate-100 text-slate-700',
  temporarily_closed: 'bg-orange-50 text-orange-800',
  suspended: 'bg-red-50 text-red-800',
  deleted: 'bg-slate-100 text-slate-500',
}

const lifecycleActions: Partial<Record<ShopStatus, { status: ShopStatus; label: string }[]>> = {
  published: [
    { status: 'unlisted', label: 'Unlist shop' },
    { status: 'temporarily_closed', label: 'Temporarily close shop' },
  ],
  unlisted: [
    { status: 'draft', label: 'Return to Draft' },
    { status: 'published', label: 'Publish shop' },
    { status: 'temporarily_closed', label: 'Temporarily close shop' },
  ],
  temporarily_closed: [
    { status: 'published', label: 'Reopen shop' },
    { status: 'unlisted', label: 'Make Unlisted' },
  ],
}

function matchesSearch(shop: ShopRecord, search: string): boolean {
  const term = search.trim().toLowerCase()
  return !term || shop.name.toLowerCase().includes(term) || shop.slug.toLowerCase().includes(term)
}

export function ShopList({
  sellerAccounts,
  selectedAccountId: controlledAccountId,
  onSelectedAccountChange,
}: ShopListProps) {
  const [internalAccountId, setInternalAccountId] = useState(sellerAccounts[0]?.id ?? '')
  const selectedAccountId = controlledAccountId ?? internalAccountId
  const setSelectedAccountId = onSelectedAccountChange ?? setInternalAccountId
  const [search, setSearch] = useState('')
  const [activeShopId, setActiveShopId] = useState<string | null>(null)
  const [isEditingActiveShop, setIsEditingActiveShop] = useState(false)
  const [isConfirmingPublication, setIsConfirmingPublication] = useState(false)
  const [confirmingLifecycleStatus, setConfirmingLifecycleStatus] = useState<ShopStatus | null>(null)
  const [isConfirmingDeletion, setIsConfirmingDeletion] = useState(false)
  const [isPublishing, setIsPublishing] = useState(false)
  const [lifecycleMessage, setLifecycleMessage] = useState<string | null>(null)
  const [lifecycleError, setLifecycleError] = useState<string | null>(null)
  const [publicationError, setPublicationError] = useState<string | null>(null)
  const [publicationMessage, setPublicationMessage] = useState<string | null>(null)
  const [savedMessage, setSavedMessage] = useState<string | null>(null)
  const publicationLock = useRef(false)
  const publishShop = usePublishShop()
  const updateShopStatus = useUpdateShopStatus()
  const deleteShop = useDeleteShop()
  const activeAccountId = sellerAccounts.some((account) => account.id === selectedAccountId)
    ? selectedAccountId
    : sellerAccounts[0]?.id ?? ''
  const shopsQuery = useShops(activeAccountId)
  const activeShop =
    shopsQuery.isSuccess
      ? shopsQuery.data?.find((shop) => shop.id === activeShopId) ?? null
      : null

  useEffect(() => {
    if (activeAccountId !== selectedAccountId) {
      setSelectedAccountId(activeAccountId)
      setActiveShopId(null)
      setIsEditingActiveShop(false)
      setIsConfirmingPublication(false)
      setConfirmingLifecycleStatus(null)
      setIsConfirmingDeletion(false)
      setPublicationError(null)
      setLifecycleError(null)
      setPublicationMessage(null)
      setSavedMessage(null)
    }
  }, [activeAccountId, selectedAccountId, setSelectedAccountId])

  useEffect(() => {
    if (
      activeShopId &&
      shopsQuery.isSuccess &&
      !shopsQuery.data?.some((shop) => shop.id === activeShopId)
    ) {
      setActiveShopId(null)
      setIsEditingActiveShop(false)
      setIsConfirmingPublication(false)
      setConfirmingLifecycleStatus(null)
      setIsConfirmingDeletion(false)
      setPublicationError(null)
      setLifecycleError(null)
      setPublicationMessage(null)
      setSavedMessage(null)
    }
  }, [activeShopId, shopsQuery.data, shopsQuery.isSuccess])

  const visibleShops = useMemo(
    () => (shopsQuery.data ?? []).filter((shop) => shop.status !== 'deleted' && matchesSearch(shop, search)),
    [search, shopsQuery.data],
  )

  const selectShop = (shopId: string) => {
    setActiveShopId(shopId)
    setIsEditingActiveShop(false)
    setIsConfirmingPublication(false)
    setConfirmingLifecycleStatus(null)
    setIsConfirmingDeletion(false)
    setPublicationError(null)
    setLifecycleError(null)
    setLifecycleMessage(null)
    setPublicationMessage(null)
    setSavedMessage(null)
  }

  const handleLifecycleChange = async (status: ShopStatus) => {
    if (!activeShop || updateShopStatus.isPending) return
    setLifecycleError(null)
    try {
      const updatedShop = await updateShopStatus.mutateAsync({ shopId: activeShop.id, status })
      setConfirmingLifecycleStatus(null)
      setLifecycleMessage(`${updatedShop.name} is now ${statusLabels[status]}.`)
    } catch (error) {
      setLifecycleError(error instanceof Error ? error.message : 'Could not change this shop status.')
    }
  }

  const handleShopDeletion = async () => {
    if (!activeShop || deleteShop.isPending) return
    setLifecycleError(null)
    try {
      await deleteShop.mutateAsync({ shopId: activeShop.id })
      setIsConfirmingDeletion(false)
      setActiveShopId(null)
      setLifecycleMessage(`${activeShop.name} was moved to Deleted. Its record is retained for audit.`)
    } catch (error) {
      setLifecycleError(error instanceof Error ? error.message : 'Could not delete this shop.')
    }
  }

  const handlePublish = async () => {
    if (
      !activeShop ||
      activeShop.status !== 'draft' ||
      publicationLock.current ||
      isPublishing ||
      publishShop.isPending
    ) {
      return
    }

    publicationLock.current = true
    setIsPublishing(true)
    setPublicationError(null)
    try {
      const publishedShop = await publishShop.mutateAsync({ shopId: activeShop.id })
      setIsConfirmingPublication(false)
      setPublicationMessage(`${publishedShop.name} is now published and publicly accessible.`)
    } catch (error) {
      setPublicationError(getShopErrorMessage(error, 'publish'))
    } finally {
      publicationLock.current = false
      setIsPublishing(false)
    }
  }

  return (
    <section
      className="mb-8 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
      aria-labelledby="shop-list-heading"
    >
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-brand">
            <Store size={17} />
            <h2 id="shop-list-heading" className="text-lg font-semibold text-ink">
              Your shops
            </h2>
          </div>
          <p className="text-sm text-muted">
            Shops are independent of seller accounts. Choose an account to see its shops.
          </p>
        </div>
        {sellerAccounts.length > 1 ? (
          <div className="sm:min-w-64">
            <label className={labelClasses} htmlFor="shop-list-account">
              Seller account
            </label>
            <select
              id="shop-list-account"
              className={inputClasses}
              value={activeAccountId}
              disabled={isPublishing || publishShop.isPending}
              onChange={(event) => {
                setSelectedAccountId(event.target.value)
                setActiveShopId(null)
                setIsEditingActiveShop(false)
                setIsConfirmingPublication(false)
                setPublicationError(null)
                setPublicationMessage(null)
                setSavedMessage(null)
              }}
            >
              {sellerAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </div>
        ) : sellerAccounts.length === 1 ? (
          <p className="text-sm text-muted">
            Seller account: <span className="font-medium text-ink">{sellerAccounts[0].name}</span>
          </p>
        ) : null}
      </div>

      {sellerAccounts.length > 0 ? (
        <div className="mb-4 rounded-xl border border-brand/20 bg-brand-soft/40 p-4" aria-live="polite">
          {activeShop ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-dark">
                  Active shop
                </p>
                <p className="mt-1 font-semibold text-ink">{activeShop.name}</p>
                <p className="mt-1 text-xs text-muted">
                  First published:{' '}
                  {activeShop.publishedAt
                    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(
                        new Date(activeShop.publishedAt),
                      )
                    : 'Not published'}
                </p>
                <p className="mt-1 text-xs text-muted">
                  {activeShop.status === 'published' ? (
                    <>
                      Public shop page:{' '}
                      <a
                        href={buildPublicShopUrl(activeShop.slug)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-brand-dark underline underline-offset-2 hover:text-brand"
                      >
                        {buildPublicShopUrl(activeShop.slug)}
                      </a>
                    </>
                  ) : (
                    <>
                      Shop slug (not public):{' '}
                      <code className="font-medium text-ink">{activeShop.slug}</code>
                    </>
                  )}
                  <span className="mx-2">·</span>
                  {statusLabels[activeShop.status]}
                </p>
              </div>
              {!isEditingActiveShop ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSavedMessage(null)
                      setIsConfirmingPublication(false)
                      setPublicationError(null)
                      setIsEditingActiveShop(true)
                    }}
                    className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink hover:bg-canvas"
                  >
                    Edit active shop
                  </button>
                  <a
                    href={`${import.meta.env.BASE_URL}workspace/products?shopId=${activeShop.id}`}
                    className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink hover:bg-canvas"
                  >
                    Manage products
                  </a>
                  {activeShop.status === 'draft' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPublicationError(null)
                        setPublicationMessage(null)
                        setIsConfirmingPublication(true)
                      }}
                      disabled={isPublishing || publishShop.isPending}
                      className="rounded-xl bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Publish shop
                    </button>
                  ) : null}
                </div>
              ) : null}
              {!isEditingActiveShop ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {(lifecycleActions[activeShop.status] ?? []).map(({ status, label }) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => {
                        setLifecycleError(null)
                        setConfirmingLifecycleStatus(status)
                      }}
                      disabled={updateShopStatus.isPending}
                      className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-medium text-ink hover:bg-canvas disabled:opacity-60"
                    >
                      {label}
                    </button>
                  ))}
                  {activeShop.status !== 'suspended' && activeShop.status !== 'deleted' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setLifecycleError(null)
                        setIsConfirmingDeletion(true)
                      }}
                      disabled={deleteShop.isPending}
                      className="rounded-xl border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
                    >
                      Delete shop
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : activeShopId && shopsQuery.isLoading ? (
            <p className="text-sm text-muted" role="status">Verifying the selected shop…</p>
          ) : (
            <p className="text-sm text-muted">No active shop selected.</p>
          )}
          {activeShop && isEditingActiveShop ? (
            <div className="mt-4 border-t border-brand/15 pt-4">
              <ShopEditForm
                shopId={activeShop.id}
                onClose={() => setIsEditingActiveShop(false)}
                onSaved={(updatedShop) => {
                  setSavedMessage(`${updatedShop.name} was saved.`)
                  setIsEditingActiveShop(false)
                }}
              />
            </div>
          ) : null}
          {activeShop && confirmingLifecycleStatus ? (
            <div className="mt-4 border-t border-brand/15 pt-4" role="group" aria-label="Confirm shop status change">
              <p className="text-sm text-muted">
                Change this shop from {statusLabels[activeShop.status]} to {statusLabels[confirmingLifecycleStatus]}?
                Its URL and first publication date will be preserved.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleLifecycleChange(confirmingLifecycleStatus)}
                  disabled={updateShopStatus.isPending}
                  className="rounded-xl bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {updateShopStatus.isPending ? 'Saving…' : 'Confirm status change'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingLifecycleStatus(null)}
                  disabled={updateShopStatus.isPending}
                  className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-medium text-muted disabled:opacity-60"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {activeShop && isConfirmingDeletion ? (
            <div className="mt-4 border-t border-brand/15 pt-4" role="group" aria-label="Confirm shop deletion">
              <p className="text-sm text-muted">
                Mark {activeShop.name} as Deleted? It will disappear from your shop list and public lookup.
                Its database record will be retained for audit.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleShopDeletion()}
                  disabled={deleteShop.isPending}
                  className="rounded-xl bg-red-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {deleteShop.isPending ? 'Deleting…' : 'Confirm deletion'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsConfirmingDeletion(false)}
                  disabled={deleteShop.isPending}
                  className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-medium text-muted disabled:opacity-60"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {lifecycleError ? <p role="alert" className={`${errorClasses} mt-3`}>{lifecycleError}</p> : null}
          {lifecycleMessage ? <p role="status" className="mt-3 text-sm font-medium text-green-700">{lifecycleMessage}</p> : null}
          {activeShop && isConfirmingPublication && activeShop.status === 'draft' ? (
            <div className="mt-4 border-t border-brand/15 pt-4" role="group" aria-label="Confirm shop publication">
              <p className="text-sm text-muted">
                Publishing makes this shop publicly accessible. The 30-day trial starts only
                when the first shop under this seller account is published.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handlePublish()}
                  disabled={isPublishing || publishShop.isPending}
                  className="rounded-xl bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isPublishing || publishShop.isPending ? 'Publishing…' : 'Confirm publish'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsConfirmingPublication(false)
                    setPublicationError(null)
                  }}
                  disabled={isPublishing || publishShop.isPending}
                  className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-medium text-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Cancel
                </button>
              </div>
              {publicationError ? (
                <p role="alert" className={`${errorClasses} mt-3`}>
                  {publicationError}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {sellerAccounts.length === 0 ? (
        <p className={errorClasses} role="alert">
          No seller account is available to list shops.
        </p>
      ) : (
        <>
          <div className="relative mb-4">
            <Search
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <label className="sr-only" htmlFor="shop-list-search">
              Search shops by name or URL slug
            </label>
            <input
              id="shop-list-search"
              type="search"
              className={`${inputClasses} pl-9`}
              placeholder="Search shops by name or URL slug"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              disabled={shopsQuery.isLoading || shopsQuery.isError}
            />
          </div>

          {shopsQuery.isLoading ? (
            <p className="rounded-xl bg-canvas px-4 py-5 text-sm text-muted" role="status">
              Loading shops…
            </p>
          ) : shopsQuery.isError ? (
            <div>
              <p className={errorClasses} role="alert">
                {shopsQuery.error instanceof Error
                  ? shopsQuery.error.message
                  : 'Could not load shops for this seller account.'}
              </p>
              <button
                type="button"
                onClick={() => void shopsQuery.refetch()}
                disabled={shopsQuery.isFetching}
                className="mt-3 rounded-xl border border-line px-3 py-2 text-sm font-medium text-ink hover:bg-canvas disabled:opacity-60"
              >
                {shopsQuery.isFetching ? 'Retrying…' : 'Retry'}
              </button>
            </div>
          ) : shopsQuery.data?.length === 0 || (visibleShops.length === 0 && !search.trim()) ? (
            <p className="rounded-xl bg-canvas px-4 py-5 text-sm text-muted">
              No shops yet for this seller account. Create a shop to get started.
            </p>
          ) : visibleShops.length === 0 ? (
            <p className="rounded-xl bg-canvas px-4 py-5 text-sm text-muted" role="status">
              No shops match “{search.trim()}”.
            </p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {visibleShops.map((shop) => (
                <li key={shop.id} className="p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-ink">{shop.name}</h3>
                        <span
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusClasses[shop.status]}`}
                        >
                          {statusLabels[shop.status]}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        {shop.status === 'published' ? (
                          <>
                            Public shop page:{' '}
                            <a
                              href={buildPublicShopUrl(shop.slug)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium text-brand-dark underline underline-offset-2 hover:text-brand"
                            >
                              {buildPublicShopUrl(shop.slug)}
                            </a>
                          </>
                        ) : (
                          <>
                            Shop slug (not public):{' '}
                            <code className="font-medium text-ink">{shop.slug}</code>
                          </>
                        )}
                      </p>
                      {shop.description ? (
                        <p className="mt-2 line-clamp-2 text-sm leading-5 text-muted">
                          {shop.description}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      aria-pressed={activeShopId === shop.id}
                      disabled={activeShopId === shop.id || isPublishing || publishShop.isPending}
                      onClick={() => selectShop(shop.id)}
                      className="shrink-0 rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink transition hover:bg-canvas disabled:cursor-default disabled:bg-brand-soft disabled:text-brand-dark"
                    >
                      {activeShopId === shop.id ? 'Active shop' : 'Switch to this shop'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {savedMessage ? (
            <p role="status" className="mt-3 text-sm font-medium text-green-700">
              {savedMessage}
            </p>
          ) : null}
          {publicationMessage ? (
            <p role="status" className="mt-3 text-sm font-medium text-green-700">
              {publicationMessage}
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}
