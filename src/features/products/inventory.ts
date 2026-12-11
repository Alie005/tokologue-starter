import type { InventoryEventRecord, InventoryItemRecord, PublicAvailability } from './types'

/** Customer-facing availability label. Absence of a row means untracked (nothing shown). */
export function publicAvailabilityLabel(availability: PublicAvailability | undefined): string | null {
  if (!availability) return null
  if (!availability.isAvailable) return 'Out of stock'
  return availability.quantityOnHand !== null
    ? `${availability.quantityOnHand} available`
    : 'In stock'
}

export type StockSummaryKind =
  | 'not-set-up'
  | 'untracked'
  | 'in-stock'
  | 'out-of-stock'
  | 'variant-in-stock'
  | 'variant-out-of-stock'
  | 'variant-untracked'

export interface StockSummary {
  kind: StockSummaryKind
  label: string
}

/** Customer/seller-facing stock status for a single inventory item. Untracked is never shown as zero. */
export function stockStatusForItem(item: InventoryItemRecord): StockSummary {
  if (!item.isTracked) {
    return { kind: 'untracked', label: 'Not tracked' }
  }
  const quantity = item.quantityOnHand ?? 0
  return quantity > 0
    ? { kind: 'in-stock', label: `${quantity} in stock` }
    : { kind: 'out-of-stock', label: 'Out of stock' }
}

/** Catalogue-level summary across all inventory items belonging to one product. */
export function stockSummaryForProduct(
  items: InventoryItemRecord[],
  productId: string,
): StockSummary {
  const productItems = items.filter((item) => item.productId === productId)
  if (productItems.length === 0) {
    return { kind: 'not-set-up', label: 'Stock not set up' }
  }

  const productLevel = productItems.find((item) => item.variantId === null)
  if (productLevel) {
    return stockStatusForItem(productLevel)
  }

  const tracked = productItems.filter((item) => item.isTracked)
  if (tracked.length === 0) {
    return { kind: 'variant-untracked', label: 'Variants untracked' }
  }
  const anyInStock = tracked.some((item) => (item.quantityOnHand ?? 0) > 0)
  return anyInStock
    ? { kind: 'variant-in-stock', label: 'In stock (variants)' }
    : { kind: 'variant-out-of-stock', label: 'Out of stock (variants)' }
}

export function inventoryEventLabel(event: InventoryEventRecord): string {
  switch (event.eventKind) {
    case 'initial_stock':
      return 'Initial stock'
    case 'manual_increase':
      return 'Stock added'
    case 'manual_decrease':
      return 'Stock removed'
    case 'tracking_enabled':
      return 'Tracking enabled'
    case 'tracking_disabled':
      return 'Tracking disabled'
    case 'order_deduction':
      return 'Order deduction'
    case 'stock_restoration':
      return 'Stock restored'
  }
}

export function formatInventoryEventChange(event: InventoryEventRecord): string {
  if (event.eventKind === 'tracking_disabled') {
    return event.quantityBefore !== null
      ? `Was ${event.quantityBefore} → not tracked`
      : 'Not tracked'
  }
  if (event.eventKind === 'tracking_enabled') {
    return `Not tracked → ${event.quantityAfter ?? 0}`
  }
  if (event.quantityDelta === null) {
    return ''
  }
  const sign = event.quantityDelta > 0 ? '+' : ''
  return `${sign}${event.quantityDelta} → ${event.quantityAfter ?? 0}`
}

/** Validate an adjustment before submission. Returns an error message or null when valid. */
export function validateStockAdjustment(input: {
  direction: 'add' | 'remove'
  quantityText: string
  reason: string
  currentQuantity: number
}): string | null {
  const quantity = Number(input.quantityText)
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return 'Enter a whole-number quantity greater than zero.'
  }
  if (input.reason.trim().length === 0) {
    return 'Give a reason for this adjustment (for example “Delivery received”).'
  }
  if (input.reason.trim().length > 500) {
    return 'Keep the reason to 500 characters or fewer.'
  }
  if (input.direction === 'remove' && quantity > input.currentQuantity) {
    return `You cannot remove ${quantity} — only ${input.currentQuantity} in stock.`
  }
  return null
}

export function resultingQuantity(
  direction: 'add' | 'remove',
  quantityText: string,
  currentQuantity: number,
): number | null {
  const quantity = Number(quantityText)
  if (!Number.isInteger(quantity) || quantity <= 0) return null
  return direction === 'add' ? currentQuantity + quantity : currentQuantity - quantity
}
