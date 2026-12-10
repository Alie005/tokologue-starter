import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Package, Plus, Search } from 'lucide-react'
import { Drawer } from '../../components/ui/Drawer'
import { EmptyState } from '../../components/feedback/EmptyState'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageHeader } from '../../components/ui/PageHeader'
import { SkeletonCard } from '../../components/feedback/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { inputClasses, labelClasses } from '../auth/styles'
import { buildPublicShopUrl } from './publicShopUrl'
import { ShopCreationForm } from './ShopCreationForm'
import { ShopLookupForm } from './ShopLookupForm'
import { useSellerAccounts } from './useSellerAccounts'
import { useShops, type ShopRecord } from './useShops'

function matchesSearch(shop: ShopRecord, search: string): boolean {
  const term = search.trim().toLowerCase()
  return !term || shop.name.toLowerCase().includes(term) || shop.slug.toLowerCase().includes(term)
}

export function ShopsPage() {
  const { data: sellerAccounts = [], isLoading: accountsLoading } = useSellerAccounts()
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const activeAccountId = sellerAccounts.some((account) => account.id === selectedAccountId)
    ? selectedAccountId
    : sellerAccounts[0]?.id ?? ''
  const shopsQuery = useShops(activeAccountId)
  const [search, setSearch] = useState('')
  const [isCreatingShop, setIsCreatingShop] = useState(false)
  const [isFindingShop, setIsFindingShop] = useState(false)

  const visibleShops = useMemo(
    () => (shopsQuery.data ?? []).filter((shop) => shop.status !== 'deleted' && matchesSearch(shop, search)),
    [search, shopsQuery.data],
  )
  const hasSearch = search.trim().length > 0

  return (
    <div>
      <PageHeader
        title="Shops"
        description="Each shop has its own products, link and visibility."
        actions={
          <button
            type="button"
            onClick={() => setIsCreatingShop(true)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark sm:text-sm"
          >
            <Plus size={17} aria-hidden="true" /> Create a shop
          </button>
        }
      />

      <Drawer open={isCreatingShop} title="Create a shop" onClose={() => setIsCreatingShop(false)}>
        <ShopCreationForm sellerAccounts={sellerAccounts} onClose={() => setIsCreatingShop(false)} />
      </Drawer>
      <Drawer open={isFindingShop} title="Find a shop by link" onClose={() => setIsFindingShop(false)}>
        <ShopLookupForm sellerAccounts={sellerAccounts} />
      </Drawer>

      {sellerAccounts.length === 0 && !accountsLoading ? (
        <ErrorState title="No seller account available" message="No seller account is available to list shops." />
      ) : (
        <>
          {sellerAccounts.length > 1 ? (
            <div className="mb-5 max-w-sm">
              <label className={labelClasses} htmlFor="shop-list-account">Seller account</label>
              <select
                id="shop-list-account"
                className={inputClasses}
                value={activeAccountId}
                onChange={(event) => setSelectedAccountId(event.target.value)}
              >
                {sellerAccounts.map((account) => (
                  <option key={account.id} value={account.id}>{account.name}</option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="relative mb-6">
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <label className="sr-only" htmlFor="shop-list-search">Search shops by name or URL slug</label>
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
            <div role="status" aria-label="Loading shops" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : shopsQuery.isError ? (
            <ErrorState
              title="Couldn’t load your shops"
              message={shopsQuery.error instanceof Error ? shopsQuery.error.message : 'Could not load shops for this seller account.'}
              onRetry={() => void shopsQuery.refetch()}
            />
          ) : visibleShops.length === 0 ? (
            hasSearch ? (
              <EmptyState
                title={`No shops match “${search.trim()}”`}
                description="Try a different search term."
                action={(
                  <button type="button" onClick={() => setSearch('')} className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas">
                    Clear search
                  </button>
                )}
              />
            ) : (
              <EmptyState
                title="No shops yet"
                description="Create your first shop to start selling. It begins as a draft — only you can see it until you publish."
                action={(
                  <button type="button" onClick={() => setIsCreatingShop(true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">
                    <Plus size={16} aria-hidden="true" /> Create a shop
                  </button>
                )}
              />
            )
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {visibleShops.map((shop) => (
                <li key={shop.id} className="flex flex-col rounded-2xl border border-line bg-white p-5 shadow-soft">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="min-w-0 truncate text-lg font-semibold text-ink">{shop.name}</h2>
                    <StatusBadge kind="shop" status={shop.status} />
                  </div>
                  {shop.description ? (
                    <p className="mt-2 line-clamp-2 text-sm leading-5 text-muted">{shop.description}</p>
                  ) : null}
                  <p className="mt-3 truncate text-xs text-muted">
                    {shop.status === 'published' || shop.status === 'unlisted' ? (
                      <>
                        Shop link:{' '}
                        <a href={buildPublicShopUrl(shop.slug)} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-dark underline underline-offset-2">
                          {buildPublicShopUrl(shop.slug)}
                        </a>
                      </>
                    ) : (
                      <>
                        Shop link not public yet · <code className="font-medium text-ink">{shop.slug}</code>
                      </>
                    )}
                  </p>
                  <div className="mt-auto flex flex-wrap gap-2 pt-5">
                    <Link
                      to={`/workspace/shops/${shop.id}`}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-dark"
                    >
                      Open shop <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                    <Link
                      to={`/workspace/shops/${shop.id}/products`}
                      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-canvas"
                    >
                      <Package size={15} aria-hidden="true" /> Products
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-8 border-t border-line pt-5">
            <button
              type="button"
              onClick={() => setIsFindingShop(true)}
              className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark hover:underline"
            >
              Find a shop by its link →
            </button>
          </div>
        </>
      )}
    </div>
  )
}
