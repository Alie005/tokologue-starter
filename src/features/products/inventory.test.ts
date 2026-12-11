import { describe, expect, it } from 'vitest'
import {
  formatInventoryEventChange,
  inventoryEventLabel,
  publicAvailabilityLabel,
  resultingQuantity,
  stockStatusForItem,
  stockSummaryForProduct,
  validateStockAdjustment,
} from './inventory'
import type { InventoryEventRecord, InventoryItemRecord } from './types'

function makeItem(overrides: Partial<InventoryItemRecord> = {}): InventoryItemRecord {
  return {
    id: 'item-1',
    shopId: 'shop-1',
    productId: 'product-1',
    variantId: null,
    isTracked: true,
    quantityOnHand: 5,
    showStockToCustomers: false,
    lowStockThreshold: null,
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    ...overrides,
  }
}

function makeEvent(overrides: Partial<InventoryEventRecord> = {}): InventoryEventRecord {
  return {
    id: 'event-1',
    inventoryItemId: 'item-1',
    shopId: 'shop-1',
    productId: 'product-1',
    variantId: null,
    eventKind: 'manual_increase',
    quantityBefore: 5,
    quantityDelta: 3,
    quantityAfter: 8,
    reason: 'Delivery received',
    actorKind: 'seller',
    actorProfileId: 'user-1',
    operationRef: null,
    createdAt: '2026-12-11T00:00:00.000Z',
    ...overrides,
  }
}

describe('stockStatusForItem', () => {
  it('distinguishes untracked from tracked zero', () => {
    expect(stockStatusForItem(makeItem({ isTracked: false, quantityOnHand: null }))).toEqual({
      kind: 'untracked',
      label: 'Not tracked',
    })
    expect(stockStatusForItem(makeItem({ quantityOnHand: 0 }))).toEqual({
      kind: 'out-of-stock',
      label: 'Out of stock',
    })
  })

  it('shows quantity when tracked and positive', () => {
    expect(stockStatusForItem(makeItem({ quantityOnHand: 12 })).label).toBe('12 in stock')
  })
})

describe('stockSummaryForProduct', () => {
  it('reports not-set-up when no items exist', () => {
    expect(stockSummaryForProduct([], 'product-1').kind).toBe('not-set-up')
  })

  it('uses the product-level item when present', () => {
    const items = [makeItem({ quantityOnHand: 2 })]
    expect(stockSummaryForProduct(items, 'product-1')).toEqual({ kind: 'in-stock', label: '2 in stock' })
  })

  it('summarizes variant-level items without inventing a product quantity', () => {
    const items = [
      makeItem({ id: 'v1', variantId: 'variant-1', quantityOnHand: 0 }),
      makeItem({ id: 'v2', variantId: 'variant-2', quantityOnHand: 4 }),
    ]
    expect(stockSummaryForProduct(items, 'product-1').kind).toBe('variant-in-stock')
    expect(
      stockSummaryForProduct(items.map((i) => ({ ...i, quantityOnHand: 0 })), 'product-1').kind,
    ).toBe('variant-out-of-stock')
  })

  it('ignores items belonging to other products', () => {
    const items = [makeItem({ productId: 'other-product' })]
    expect(stockSummaryForProduct(items, 'product-1').kind).toBe('not-set-up')
  })
})

describe('validateStockAdjustment', () => {
  it('rejects zero, negative, fractional, and empty quantities', () => {
    for (const quantityText of ['0', '-1', '1.5', '', 'abc']) {
      expect(
        validateStockAdjustment({ direction: 'add', quantityText, reason: 'Restock', currentQuantity: 5 }),
      ).not.toBeNull()
    }
  })

  it('requires a reason within 500 characters', () => {
    expect(validateStockAdjustment({ direction: 'add', quantityText: '2', reason: '  ', currentQuantity: 5 })).not.toBeNull()
    expect(
      validateStockAdjustment({ direction: 'add', quantityText: '2', reason: 'x'.repeat(501), currentQuantity: 5 }),
    ).not.toBeNull()
  })

  it('rejects removals exceeding current stock', () => {
    expect(
      validateStockAdjustment({ direction: 'remove', quantityText: '6', reason: 'Sold', currentQuantity: 5 }),
    ).toMatch(/cannot remove 6/)
  })

  it('accepts valid add and remove adjustments', () => {
    expect(validateStockAdjustment({ direction: 'add', quantityText: '2', reason: 'Delivery', currentQuantity: 5 })).toBeNull()
    expect(validateStockAdjustment({ direction: 'remove', quantityText: '5', reason: 'Sold', currentQuantity: 5 })).toBeNull()
  })
})

describe('resultingQuantity', () => {
  it('previews add and remove results', () => {
    expect(resultingQuantity('add', '3', 5)).toBe(8)
    expect(resultingQuantity('remove', '5', 5)).toBe(0)
    expect(resultingQuantity('add', '', 5)).toBeNull()
  })
})

describe('inventory event formatting', () => {
  it('labels every kind', () => {
    expect(inventoryEventLabel(makeEvent({ eventKind: 'initial_stock' }))).toBe('Initial stock')
    expect(inventoryEventLabel(makeEvent({ eventKind: 'tracking_enabled' }))).toBe('Tracking enabled')
    expect(inventoryEventLabel(makeEvent({ eventKind: 'tracking_disabled' }))).toBe('Tracking disabled')
    expect(inventoryEventLabel(makeEvent({ eventKind: 'order_deduction' }))).toBe('Order deduction')
    expect(inventoryEventLabel(makeEvent({ eventKind: 'stock_restoration' }))).toBe('Stock restored')
  })

  it('formats quantity changes including tracking transitions', () => {
    expect(formatInventoryEventChange(makeEvent())).toBe('+3 → 8')
    expect(
      formatInventoryEventChange(
        makeEvent({ eventKind: 'tracking_disabled', quantityBefore: 7, quantityDelta: null, quantityAfter: null }),
      ),
    ).toBe('Was 7 → not tracked')
    expect(
      formatInventoryEventChange(
        makeEvent({ eventKind: 'tracking_enabled', quantityBefore: null, quantityDelta: null, quantityAfter: 4 }),
      ),
    ).toBe('Not tracked → 4')
  })
})

describe('publicAvailabilityLabel', () => {
  it('shows nothing for untracked products (no row)', () => {
    expect(publicAvailabilityLabel(undefined)).toBeNull()
  })

  it('never reveals quantity unless the row carries it', () => {
    expect(publicAvailabilityLabel({ productId: 'p', variantId: null, isAvailable: true, quantityOnHand: null })).toBe('In stock')
    expect(publicAvailabilityLabel({ productId: 'p', variantId: null, isAvailable: true, quantityOnHand: 3 })).toBe('3 available')
    expect(publicAvailabilityLabel({ productId: 'p', variantId: null, isAvailable: false, quantityOnHand: 0 })).toBe('Out of stock')
  })
})
