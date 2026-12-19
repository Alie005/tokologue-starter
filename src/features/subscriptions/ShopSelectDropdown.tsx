import { useMemo, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import {
  COVERAGE_STATE_LABELS,
  filterShopsByName,
  paginateList,
  shopStatusLabel,
  type BillingShop,
} from './billing'

export interface ShopEligibility {
  eligible: boolean
  reason?: string
}

interface ShopSelectDropdownProps {
  shops: BillingShop[]
  selectedIds: string[]
  onToggle: (shopId: string) => void
  onSelectAll: (eligibleIds: string[]) => void
  onClear: () => void
  eligibilityFor: (shop: BillingShop) => ShopEligibility
  allowSelectAll?: boolean
  maxSelectable?: number
  title?: string
}

const PAGE_SIZE = 5

export function ShopSelectDropdown({
  shops,
  selectedIds,
  onToggle,
  onSelectAll,
  onClear,
  eligibilityFor,
  allowSelectAll = true,
  maxSelectable = 500,
  title = "Select shops covered by this plan",
}: ShopSelectDropdownProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)

  const filtered = useMemo(() => filterShopsByName(shops, query), [shops, query])
  const { pageItems, currentPage, pageCount } = paginateList(filtered, page, PAGE_SIZE)

  const eligibleIds = useMemo(
    () =>
      filtered
        .filter((shop) => eligibilityFor(shop).eligible)
        .map((shop) => shop.shopId)
        .slice(0, maxSelectable),
    [filtered, eligibilityFor, maxSelectable],
  )

  const selectedNames = useMemo(() => {
    const byId = new Map(shops.map((shop) => [shop.shopId, shop.shopName]))
    return selectedIds
      .map((shopId) => byId.get(shopId))
      .filter((name): name is string => Boolean(name))
  }, [shops, selectedIds])

  return (
    <div>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-none border border-line bg-white px-3.5 py-2.5 text-left text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <span>
          Shops{' '}
          <span className="text-muted">
            ({selectedIds.length} selected)
          </span>
        </span>
        <ChevronDown size={18} aria-hidden="true" className="shrink-0 text-muted" />
      </button>

      {selectedNames.length > 0 ? (
        <p className="mt-2 text-sm text-muted">
          Selected:{' '}
          <span className="font-medium text-ink">{selectedNames.join(', ')}</span>
        </p>
      ) : null}

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg bg-brand-dark p-6 text-white shadow-none">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3 className="text-lg font-semibold text-white">{title}</h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
              >
                ✕
              </button>
            </div>

            <label className="block text-sm font-medium text-white/80">
              Search shops
              <span className="relative mt-1.5 block">
                <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/50" />
                <input
                  type="search"
                  aria-label="Search shops by name"
                  placeholder="Type a shop name"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setPage(1)
                  }}
                  className="w-full border border-white/25 bg-white/10 py-2.5 pl-10 pr-3.5 text-base text-white placeholder-white/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                />
              </span>
            </label>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {allowSelectAll ? (
                <button
                  type="button"
                  onClick={() => onSelectAll(eligibleIds)}
                  className="border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
                >
                  Select all eligible ({eligibleIds.length})
                </button>
              ) : null}
              <button
                type="button"
                onClick={onClear}
                disabled={selectedIds.length === 0}
                className="border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-50"
              >
                Clear selection
              </button>
            </div>

            <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
              {pageItems.map((shop) => {
                const eligibility = eligibilityFor(shop)
                const checked = selectedIds.includes(shop.shopId)
                return (
                  <label
                    key={shop.shopId}
                    className={`flex min-h-11 items-center gap-3 border border-white/20 px-3.5 py-2.5 text-sm text-white ${
                      eligibility.eligible ? 'cursor-pointer hover:bg-white/10' : 'opacity-60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!eligibility.eligible}
                      onChange={() => onToggle(shop.shopId)}
                      aria-label={`Select ${shop.shopName}`}
                      className="h-5 w-5 shrink-0 accent-[#0f7a4d]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{shop.shopName}</span>
                      <span className="block text-xs text-white/70">
                        {shopStatusLabel(shop.shopStatus)} · {COVERAGE_STATE_LABELS[shop.coverageState]}
                      </span>
                      {!eligibility.eligible && eligibility.reason ? (
                        <span className="block text-xs font-medium text-amber-300">
                          {eligibility.reason}
                        </span>
                      ) : null}
                    </span>
                  </label>
                )
              })}
              {filtered.length === 0 ? (
                <p className="text-sm text-white/70">No shops match your search.</p>
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/20 pt-4">
              <p className="text-sm text-white/70" role="status">
                Page {currentPage} of {pageCount}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous page"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={currentPage <= 1}
                  className="border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  aria-label="Next page"
                  onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                  disabled={currentPage >= pageCount}
                  className="border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex min-h-11 items-center bg-emerald-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
