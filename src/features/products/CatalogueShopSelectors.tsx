import { Link } from 'react-router-dom'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import type { SellerAccount } from '../shops/useSellerAccounts'
import type { ShopRecord } from '../shops/useShops'
import { getProductErrorMessage } from './productErrors'

interface CatalogueShopSelectorsProps {
  isLoading: boolean
  isError: boolean
  error: unknown
  sellerAccounts: SellerAccount[]
  activeAccountId: string
  onAccountChange: (accountId: string) => void
  shopsLoading: boolean
  shops: ShopRecord[]
  activeShopId: string
  onShopChange: (shopId: string) => void
  activeShop: ShopRecord | null
}

export function CatalogueShopSelectors({
  isLoading,
  isError,
  error,
  sellerAccounts,
  activeAccountId,
  onAccountChange,
  shopsLoading,
  shops,
  activeShopId,
  onShopChange,
  activeShop,
}: CatalogueShopSelectorsProps) {
  return (
    <section className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-label="Catalogue shop selectors">
      {isLoading ? (
        <p className="text-sm text-muted" role="status">Loading your seller account…</p>
      ) : isError ? (
        <p role="alert" className={errorClasses}>
          {getProductErrorMessage(error, 'Could not load your seller account.')}
        </p>
      ) : sellerAccounts.length === 0 ? (
        <p className="text-sm text-muted">No seller account is available. Create one from the workspace first.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClasses} htmlFor="catalogue-account">Seller account</label>
            <select
              id="catalogue-account"
              className={inputClasses}
              value={activeAccountId}
              onChange={(event) => onAccountChange(event.target.value)}
            >
              {sellerAccounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClasses} htmlFor="catalogue-shop">Shop</label>
            {shopsLoading ? (
              <p className="py-2.5 text-sm text-muted" role="status">Loading shops…</p>
            ) : shops.length === 0 ? (
              <p className="py-2.5 text-sm text-muted">
                No shops yet.{' '}
                <Link to="/workspace/shops" className="font-semibold text-brand-dark underline">
                  Create a shop in the workspace
                </Link>
              </p>
            ) : (
              <select
                id="catalogue-shop"
                className={inputClasses}
                value={activeShopId}
                onChange={(event) => onShopChange(event.target.value)}
              >
                {shops.map((shop) => (
                  <option key={shop.id} value={shop.id}>
                    {shop.name} ({shop.status.replace('_', ' ')})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}
      {activeShop ? (
        <p className="mt-3 text-xs text-muted">
          Showing products for <span className="font-semibold text-ink">{activeShop.name}</span> only.
          {' '}Publication requires this shop to be Published.
        </p>
      ) : null}
    </section>
  )
}
