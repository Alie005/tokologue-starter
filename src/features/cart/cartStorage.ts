import type { CartItem, CartState } from './types'

const STORAGE_KEY = 'tokologue_cart_v1'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isCartItem(value: unknown): value is CartItem {
  if (!isRecord(value)) return false
  return (
    typeof value.lineId === 'string' &&
    typeof value.productId === 'string' &&
    (typeof value.variantId === 'string' || value.variantId === null) &&
    typeof value.title === 'string' &&
    (typeof value.variantName === 'string' || value.variantName === null) &&
    isRecord(value.variantAttributes) &&
    Object.values(value.variantAttributes).every((v) => typeof v === 'string') &&
    typeof value.unitPriceMinor === 'number' &&
    Number.isInteger(value.unitPriceMinor) &&
    value.unitPriceMinor >= 0 &&
    (value.pendingUnitPriceMinor === undefined ||
      value.pendingUnitPriceMinor === null ||
      (typeof value.pendingUnitPriceMinor === 'number' &&
        Number.isInteger(value.pendingUnitPriceMinor) &&
        value.pendingUnitPriceMinor >= 0)) &&
    typeof value.quantity === 'number' &&
    Number.isInteger(value.quantity) &&
    value.quantity > 0 &&
    (typeof value.imagePath === 'string' || value.imagePath === null)
  )
}

export function readCart(): CartState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return null
    if (parsed.version !== 1) return null
    if (typeof parsed.shopSlug !== 'string' || !parsed.shopSlug) return null
    if (typeof parsed.shopName !== 'string' || !parsed.shopName) return null
    if (typeof parsed.updatedAt !== 'string') return null
    if (!Array.isArray(parsed.items)) return null
    const items = parsed.items.filter(isCartItem)
    return {
      version: 1,
      shopSlug: parsed.shopSlug,
      shopName: parsed.shopName,
      updatedAt: parsed.updatedAt,
      items,
    }
  } catch {
    return null
  }
}

export function writeCart(cart: CartState | null): void {
  if (typeof window === 'undefined') return
  try {
    if (!cart || cart.items.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY)
      return
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cart))
  } catch {
    // Storage may be unavailable (private mode/quota). Cart remains in-memory.
  }
}

export function clearStoredCart(): void {
  writeCart(null)
}
