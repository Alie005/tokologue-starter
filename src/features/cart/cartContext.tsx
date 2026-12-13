import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { readCart, writeCart } from './cartStorage'
import type { CartItem, CartState, CartSummary } from './types'

export interface AddCartItemInput {
  shopSlug: string
  shopName: string
  productId: string
  variantId: string | null
  title: string
  variantName: string | null
  variantAttributes: Record<string, string>
  unitPriceMinor: number
  quantity: number
  imagePath: string | null
}

export type AddToCartResult =
  | { status: 'added' }
  | { status: 'needs-confirmation'; existingShopName: string }

interface CartContextValue {
  cart: CartState | null
  summary: CartSummary
  addItem: (input: AddCartItemInput, options?: { replace?: boolean }) => AddToCartResult
  setQuantity: (lineId: string, quantity: number) => void
  removeItem: (lineId: string) => void
  clearCart: () => void
  applyPendingPrices: (updates: Record<string, number>) => void
  acknowledgePrices: (lineIds?: string[]) => void
}

const CartContext = createContext<CartContextValue | null>(null)

function nowIso(): string {
  return new Date().toISOString()
}

function lineIdFor(productId: string, variantId: string | null): string {
  return `${productId}::${variantId ?? 'base'}`
}

function summarize(cart: CartState | null): CartSummary {
  const items = cart?.items ?? []
  return {
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotalMinor: items.reduce(
      (sum, item) => sum + (item.pendingUnitPriceMinor ?? item.unitPriceMinor) * item.quantity,
      0,
    ),
  }
}

function normalizeQuantity(quantity: number): number {
  if (!Number.isFinite(quantity)) return 1
  return Math.max(1, Math.floor(quantity))
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartState | null>(() => readCart())

  useEffect(() => {
    writeCart(cart)
  }, [cart])

  const value = useMemo<CartContextValue>(() => {
    function addItem(input: AddCartItemInput, options?: { replace?: boolean }): AddToCartResult {
      const lineId = lineIdFor(input.productId, input.variantId)
      const qty = normalizeQuantity(input.quantity)

      if (cart && cart.shopSlug !== input.shopSlug && !options?.replace) {
        return { status: 'needs-confirmation', existingShopName: cart.shopName }
      }

      setCart((current) => {
        const base: CartState =
          current && current.shopSlug === input.shopSlug && !options?.replace
            ? current
            : {
                version: 1,
                shopSlug: input.shopSlug,
                shopName: input.shopName,
                items: [],
                updatedAt: nowIso(),
              }

        const existing = base.items.find((item) => item.lineId === lineId)
        const nextItems: CartItem[] = existing
          ? base.items.map((item) =>
              item.lineId === lineId
                ? {
                    ...item,
                    quantity: item.quantity + qty,
                    unitPriceMinor: input.unitPriceMinor,
                    pendingUnitPriceMinor: null,
                    title: input.title,
                    variantName: input.variantName,
                    variantAttributes: input.variantAttributes,
                    imagePath: input.imagePath ?? item.imagePath,
                  }
                : item,
            )
          : [
              ...base.items,
              {
                lineId,
                productId: input.productId,
                variantId: input.variantId,
                title: input.title,
                variantName: input.variantName,
                variantAttributes: input.variantAttributes,
                unitPriceMinor: input.unitPriceMinor,
                quantity: qty,
                imagePath: input.imagePath,
              },
            ]

        return { ...base, items: nextItems, updatedAt: nowIso() }
      })
      return { status: 'added' }
    }

    function setQuantity(lineId: string, quantity: number) {
      setCart((current) => {
        if (!current) return current
        const nextQty = Math.floor(quantity)
        if (!Number.isFinite(nextQty) || nextQty <= 0) {
          const items = current.items.filter((item) => item.lineId !== lineId)
          return items.length === 0 ? null : { ...current, items, updatedAt: nowIso() }
        }
        return {
          ...current,
          updatedAt: nowIso(),
          items: current.items.map((item) =>
            item.lineId === lineId ? { ...item, quantity: nextQty } : item,
          ),
        }
      })
    }

    function removeItem(lineId: string) {
      setCart((current) => {
        if (!current) return current
        const items = current.items.filter((item) => item.lineId !== lineId)
        return items.length === 0 ? null : { ...current, items, updatedAt: nowIso() }
      })
    }

    function clearCart() {
      setCart(null)
    }

    function applyPendingPrices(updates: Record<string, number>) {
      setCart((current) => {
        if (!current) return current
        let changed = false
        const items = current.items.map((item) => {
          const pending = updates[item.lineId]
          if (
            pending === undefined ||
            pending === item.unitPriceMinor ||
            pending === item.pendingUnitPriceMinor
          ) {
            return item
          }
          changed = true
          return { ...item, pendingUnitPriceMinor: pending }
        })
        return changed ? { ...current, items, updatedAt: nowIso() } : current
      })
    }

    function acknowledgePrices(lineIds?: string[]) {
      setCart((current) => {
        if (!current) return current
        let changed = false
        const items = current.items.map((item) => {
          if (item.pendingUnitPriceMinor == null) return item
          if (lineIds && !lineIds.includes(item.lineId)) return item
          changed = true
          return { ...item, unitPriceMinor: item.pendingUnitPriceMinor, pendingUnitPriceMinor: null }
        })
        return changed ? { ...current, items, updatedAt: nowIso() } : current
      })
    }

    return { cart, summary: summarize(cart), addItem, setQuantity, removeItem, clearCart, applyPendingPrices, acknowledgePrices }
  }, [cart])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart(): CartContextValue {
  const value = useContext(CartContext)
  if (!value) {
    throw new Error('useCart must be used within a CartProvider.')
  }
  return value
}
