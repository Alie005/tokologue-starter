import { describe, expect, it } from 'vitest'
import {
  actionsForOrder,
  getSellerOrderErrorMessage,
  orderWhatsappMessage,
  whatsappChatUrl,
} from './sellerOrders'

function actionIds(status: Parameters<typeof actionsForOrder>[0], method: 'delivery' | 'collection') {
  return actionsForOrder(status, method).map((action) => action.id)
}

describe('actionsForOrder', () => {
  it('offers accept, reject, cancellation recording, and cancel-on-behalf for pending orders', () => {
    expect(actionIds('pending', 'collection')).toEqual(['accept', 'reject', 'request_cancellation', 'cancel'])
    const reject = actionsForOrder('pending', 'collection').find((a) => a.id === 'reject')
    expect(reject?.requiresReason).toBe(true)
    expect(actionsForOrder('pending', 'collection').find((a) => a.id === 'accept')?.requiresReason).toBe(false)
  })

  it('offers processing and cancellation paths for accepted orders', () => {
    expect(actionIds('accepted', 'delivery')).toEqual(['processing', 'request_cancellation', 'cancel'])
  })

  it('uses fulfilment-specific progression from processing', () => {
    expect(actionIds('processing', 'collection')).toContain('ready_for_collection')
    expect(actionIds('processing', 'collection')).not.toContain('out_for_delivery')
    expect(actionIds('processing', 'delivery')).toContain('out_for_delivery')
    expect(actionIds('processing', 'delivery')).not.toContain('ready_for_collection')
    expect(actionIds('processing', 'delivery')).toContain('completed')
  })

  it('only allows completion and cancellation from ready/out states', () => {
    expect(actionIds('ready_for_collection', 'collection')).toEqual(['completed', 'cancel'])
    expect(actionIds('out_for_delivery', 'delivery')).toEqual(['completed', 'cancel'])
  })

  it('allows approve/reject plus direct cancel-on-behalf while a cancellation is requested', () => {
    expect(actionIds('cancellation_requested', 'collection')).toEqual([
      'approve_cancellation',
      'reject_cancellation',
      'cancel',
    ])
  })

  it('offers no actions for terminal orders', () => {
    expect(actionIds('rejected', 'collection')).toEqual([])
    expect(actionIds('completed', 'delivery')).toEqual([])
    expect(actionIds('cancelled', 'collection')).toEqual([])
  })

  it('labels direct cancellation exactly as cancel-on-behalf and requires a reason', () => {
    const cancel = actionsForOrder('accepted', 'collection').find((a) => a.id === 'cancel')
    expect(cancel?.label).toBe('Cancel on behalf of customer')
    expect(cancel?.requiresReason).toBe(true)
    expect(cancel?.variant).toBe('danger')
    expect(actionsForOrder('pending', 'delivery').find((a) => a.id === 'cancel')?.label).toBe(
      'Cancel on behalf of customer',
    )
  })
})

describe('whatsappChatUrl', () => {
  it('builds a wa.me link from the digits of the normalized number', () => {
    const url = whatsappChatUrl('+254712345678', 'Hello Jane, about order ORD-1')
    expect(url).toBe(`https://wa.me/254712345678?text=${encodeURIComponent('Hello Jane, about order ORD-1')}`)
  })

  it('prefills a message with the customer first name, shop, and reference', () => {
    const message = orderWhatsappMessage({
      orderReference: 'ORD-ABC123',
      customerName: 'Jane Muthoni',
      shopName: 'Corner Shop',
      status: 'pending',
    })
    expect(message).toContain('Hello Jane')
    expect(message).toContain('Corner Shop')
    expect(message).toContain('ORD-ABC123')
  })
})

describe('getSellerOrderErrorMessage', () => {
  it('passes through seller-facing backend messages', () => {
    expect(
      getSellerOrderErrorMessage(
        new Error('Insufficient stock for Canvas Tote: requested 2, available 1. The order was not accepted and no stock was deducted.'),
      ),
    ).toContain('Insufficient stock')
    expect(getSellerOrderErrorMessage(new Error('Only a pending order can be accepted. This order is accepted.'))).toContain(
      'Only a pending order',
    )
  })

  it('maps permission and not-found errors to friendly copy', () => {
    expect(getSellerOrderErrorMessage(new Error('permission denied for function'))).toContain('permission')
    expect(getSellerOrderErrorMessage(new Error('Order was not found.'))).toContain('not found')
    expect(getSellerOrderErrorMessage(new Error('Authentication is required to accept an order.'))).toContain('session')
  })

  it('falls back for transport noise and unknown errors', () => {
    expect(getSellerOrderErrorMessage(new Error('Failed to fetch'))).toBe(
      'Could not update this order. Please try again.',
    )
    expect(getSellerOrderErrorMessage(null)).toBe('Could not update this order. Please try again.')
    expect(getSellerOrderErrorMessage({ message: 42 })).toBe('Could not update this order. Please try again.')
  })
})
