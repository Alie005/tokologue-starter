import { useLocation, useNavigate } from 'react-router-dom'
import { shopSectionPath, storeShopId, useCurrentShop } from './useCurrentShop'

export function ShopSwitcher() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { shopId, shop, shops } = useCurrentShop()

  if (shops.length === 0) return null

  if (shops.length === 1) {
    return (
      <p className="min-w-0 truncate text-sm text-muted" aria-label={`Current shop: ${shop?.name ?? ''}`}>
        <span className="font-medium text-ink">{shop?.name}</span>
      </p>
    )
  }

  return (
    <div className="min-w-0">
      <label className="sr-only" htmlFor="shop-switcher">Current shop</label>
      <select
        id="shop-switcher"
        className="min-h-11 max-w-44 truncate rounded-xl border border-line bg-white px-3 py-2 text-base font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:max-w-56 sm:text-sm"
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
    </div>
  )
}
