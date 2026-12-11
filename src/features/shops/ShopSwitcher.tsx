import { useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, Store } from 'lucide-react'
import { shopSectionPath, storeShopId, useCurrentShop } from './useCurrentShop'

export function ShopSwitcher() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { shopId, shop, shops } = useCurrentShop()

  if (shops.length === 0) return null

  if (shops.length === 1) {
    return (
      <p
        className="inline-flex min-h-11 min-w-0 items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-muted"
        aria-label={`Current shop: ${shop?.name ?? ''}`}
      >
        <Store size={16} className="shrink-0 text-brand-dark" aria-hidden="true" />
        <span className="max-w-36 truncate font-medium text-ink sm:max-w-48">{shop?.name}</span>
      </p>
    )
  }

  return (
    <div className="relative min-w-0">
      <Store
        size={16}
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-dark"
      />
      <label className="sr-only" htmlFor="shop-switcher">Current shop</label>
      <select
        id="shop-switcher"
        className="min-h-11 max-w-44 appearance-none truncate rounded-xl border border-line bg-white py-2 pl-9 pr-8 text-base font-semibold text-ink shadow-sm transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:max-w-60 sm:text-sm"
        value={shopId}
        onChange={(event) => {
          const nextShopId = event.target.value
          if (!nextShopId) return
          storeShopId(nextShopId)
          navigate(shopSectionPath(pathname, nextShopId))
        }}
      >
        {shops.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
        ))}
      </select>
      <ChevronDown
        size={16}
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"
      />
    </div>
  )
}
