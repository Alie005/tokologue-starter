import { useMemo, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { Button } from '../../components/ui/Button'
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
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-line bg-white px-3.5 py-2.5 text-left text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <span>
          Shops{' '}
          <span className="text-muted">
            ({selectedIds.length} selected)
          </span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {selectedNames.length > 0 ? (
        <p className="mt-2 text-sm text-muted">
          Selected:{' '}
          <span className="font-medium text-ink">{selectedNames.join(', ')}</span>
        </p>
      ) : null}

      {open ? (
        <div className="mt-2 rounded-xl border border-line bg-white p-3">
          <label className="block text-sm font-semibold text-ink">
            Search shops
            <span className="relative mt-1.5 block">
              <Search
                size={17}
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                aria-label="Search shops by name"
                placeholder="Type a shop name"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setPage(1)
                }}
                className="w-full rounded-xl border border-line bg-white py-2.5 pl-10 pr-3.5 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
            </span>
          </label>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {allowSelectAll ? (
              <Button
                variant="secondary"
                onClick={() => onSelectAll(eligibleIds)}
              >
                Select all eligible ({eligibleIds.length})
              </Button>
            ) : null}
            <Button
              variant="tertiary"
              onClick={onClear}
              disabled={selectedIds.length === 0}
            >
              Clear selection
            </Button>
          </div>

          <div className="mt-3 space-y-2">
            {pageItems.map((shop) => {
              const eligibility = eligibilityFor(shop)
              const checked = selectedIds.includes(shop.shopId)
              return (
                <label
                  key={shop.shopId}
                  className={`flex min-h-11 items-center gap-3 rounded-xl border border-line px-3.5 py-2.5 text-sm text-ink ${
                    eligibility.eligible ? 'cursor-pointer hover:bg-canvas' : 'opacity-70'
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
                    <span className="block text-xs text-muted">
                      {shopStatusLabel(shop.shopStatus)} · {COVERAGE_STATE_LABELS[shop.coverageState]}
                    </span>
                    {!eligibility.eligible && eligibility.reason ? (
                      <span className="block text-xs font-medium text-red-700">
                        {eligibility.reason}
                      </span>
                    ) : null}
                  </span>
                </label>
              )
            })}
            {filtered.length === 0 ? (
              <p className="text-sm text-muted">No shops match your search.</p>
            ) : null}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted" role="status">
              Page {currentPage} of {pageCount}
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                aria-label="Previous page"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={currentPage <= 1}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                aria-label="Next page"
                onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                disabled={currentPage >= pageCount}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
