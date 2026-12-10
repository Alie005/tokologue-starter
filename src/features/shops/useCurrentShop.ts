import { useEffect, useMemo } from 'react'
import { useParams } from 'react-router-dom'
import { useSellerAccounts } from './useSellerAccounts'
import { useShops, type ShopRecord } from './useShops'

export const LAST_SHOP_STORAGE_KEY = 'tokologue.lastShopId'

export function readStoredShopId(): string | null {
  try {
    return window.localStorage.getItem(LAST_SHOP_STORAGE_KEY)
  } catch {
    return null
  }
}

export function storeShopId(shopId: string): void {
  try {
    window.localStorage.setItem(LAST_SHOP_STORAGE_KEY, shopId)
  } catch {
    // Storage can be unavailable (private mode); shop context still works via URL.
  }
}

/**
 * Resolve the current shop id: URL param wins, then the last-used shop,
 * then the first shop. Unknown ids are ignored so a bad link never strands
 * the seller on an empty shop.
 */
export function resolveCurrentShopId(
  paramShopId: string | undefined,
  storedShopId: string | null,
  shops: Pick<ShopRecord, 'id'>[],
): string {
  if (paramShopId && shops.some((shop) => shop.id === paramShopId)) return paramShopId
  if (storedShopId && shops.some((shop) => shop.id === storedShopId)) return storedShopId
  return shops[0]?.id ?? ''
}

/** Build the equivalent URL for another shop, keeping the current section. */
export function shopSectionPath(pathname: string, nextShopId: string): string {
  const segments = pathname.split('/').filter(Boolean)
  const shopsIndex = segments.indexOf('shops')
  if (shopsIndex >= 0 && segments[shopsIndex + 1]) {
    const rest = segments.slice(shopsIndex + 2).join('/')
    return rest ? `/workspace/shops/${nextShopId}/${rest}` : `/workspace/shops/${nextShopId}`
  }
  if (segments[0] === 'workspace' && segments[1] === 'products') {
    return `/workspace/shops/${nextShopId}/products`
  }
  return `/workspace/shops/${nextShopId}`
}

export interface CurrentShop {
  shopId: string
  shop: ShopRecord | null
  shops: ShopRecord[]
  isLoading: boolean
  isError: boolean
}

export function useCurrentShop(): CurrentShop {
  const { shopId: paramShopId } = useParams()
  const { data: sellerAccounts = [], isLoading: accountsLoading } = useSellerAccounts()
  const primaryAccountId = sellerAccounts[0]?.id ?? ''
  const shopsQuery = useShops(primaryAccountId)
  const shops = useMemo(() => shopsQuery.data ?? [], [shopsQuery.data])

  const shopId = resolveCurrentShopId(paramShopId, readStoredShopId(), shops)
  const shop = shops.find((candidate) => candidate.id === shopId) ?? null

  useEffect(() => {
    if (paramShopId && shops.some((candidate) => candidate.id === paramShopId)) {
      storeShopId(paramShopId)
    }
  }, [paramShopId, shops])

  return {
    shopId,
    shop,
    shops,
    isLoading: accountsLoading || shopsQuery.isLoading,
    isError: shopsQuery.isError,
  }
}
