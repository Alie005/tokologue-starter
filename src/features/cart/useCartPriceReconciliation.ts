import { useEffect } from 'react'
import { useQueries } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useCart } from './cartContext'

interface RawPublicProductRow {
  product_id: string
  price_minor: number | string
}

interface RawPublicVariantRow {
  id: string
  price_minor: number | string | null
}

/**
 * Reconciles stored cart prices against currently published prices.
 * When a published price differs from the captured cart price, the current
 * price is recorded as `pendingUnitPriceMinor` on the cart line (persisted),
 * so the UI can show both prices, price quantity changes at the new price,
 * and require acknowledgement before submission. The captured price is never
 * overwritten by reconciliation itself.
 */
export function useCartPriceReconciliation() {
  const { cart, applyPendingPrices } = useCart()
  const slug = cart?.shopSlug ?? ''
  const items = cart?.items ?? []

  const productIds = [...new Set(items.map((item) => item.productId))]
  const variantKeys = [
    ...new Map(
      items
        .filter((item) => item.variantId)
        .map((item) => [`${item.productId}::${item.variantId}`, item] as const),
    ).values(),
  ]

  const productQueries = useQueries({
    queries: productIds.map((productId) => ({
      queryKey: ['cart-reconcile-product', slug, productId],
      enabled: Boolean(slug) && Boolean(productId) && Boolean(supabase),
      staleTime: 30_000,
      queryFn: async (): Promise<number | null> => {
        if (!supabase) return null
        const { data, error } = await supabase.rpc('get_public_product', {
          p_shop_slug: slug,
          p_product_id: productId,
        })
        if (error) return null
        const row = ((data as RawPublicProductRow[] | null) ?? [])[0]
        return row ? Number(row.price_minor) : null
      },
    })),
  })

  const variantQueries = useQueries({
    queries: variantKeys.map((item) => ({
      queryKey: ['cart-reconcile-variants', slug, item.productId],
      enabled: Boolean(slug) && Boolean(item.variantId) && Boolean(supabase),
      staleTime: 30_000,
      queryFn: async (): Promise<Array<{ id: string; priceMinor: number | null }>> => {
        if (!supabase) return []
        const { data, error } = await supabase.rpc('list_public_product_variants', {
          p_shop_slug: slug,
          p_product_id: item.productId,
        })
        if (error) return []
        return ((data as RawPublicVariantRow[] | null) ?? []).map((row) => ({
          id: row.id,
          priceMinor: row.price_minor === null ? null : Number(row.price_minor),
        }))
      },
    })),
  })

  const productPriceById = new Map<string, number>()
  productIds.forEach((productId, index) => {
    const price = productQueries[index]?.data
    if (typeof price === 'number') productPriceById.set(productId, price)
  })

  const updates: Record<string, number> = {}
  for (const item of items) {
    const productPrice = productPriceById.get(item.productId)
    if (productPrice === undefined) continue
    let currentPrice = productPrice
    if (item.variantId) {
      const variantIndex = variantKeys.findIndex(
        (candidate) => candidate.productId === item.productId && candidate.variantId === item.variantId,
      )
      const variants = variantIndex >= 0 ? variantQueries[variantIndex]?.data : undefined
      if (!variants) continue
      const variant = variants.find((candidate) => candidate.id === item.variantId)
      if (!variant) continue
      currentPrice = variant.priceMinor ?? productPrice
    }
    if (currentPrice !== item.unitPriceMinor && currentPrice !== item.pendingUnitPriceMinor) {
      updates[item.lineId] = currentPrice
    }
  }

  const updatesKey = JSON.stringify(updates)
  useEffect(() => {
    if (updatesKey === '{}') return
    applyPendingPrices(JSON.parse(updatesKey) as Record<string, number>)
  }, [updatesKey, applyPendingPrices])
}
