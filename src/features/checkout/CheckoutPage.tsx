import { useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { errorClasses, inputClasses, labelClasses, primaryButtonClasses } from '../auth/styles'
import { cartLineLabel, makeIdempotencyKey, normalizeWhatsAppNumber } from '../cart/cart'
import { useCart } from '../cart/cartContext'
import { useCartPriceReconciliation } from '../cart/useCartPriceReconciliation'
import type { CartItem } from '../cart/types'
import { formatKes } from '../products/money'
import { publicShopPath } from '../shops/publicShopUrl'
import { usePublicShopCheckoutInfo } from './useCheckout'
import type { OrderConfirmation } from '../orders/types'

type FulfillmentMethod = 'delivery' | 'collection'

interface PriceMismatch {
  productId: string
  variantId: string | null
  expected: number
  actual: number
}

function parsePriceMismatches(error: unknown): PriceMismatch[] | null {
  const message = error instanceof Error ? error.message : typeof (error as { message?: unknown })?.message === 'string' ? String((error as { message: string }).message) : ''
  if (!message.includes('PRICE_CHANGED')) return null
  const detail = typeof (error as { details?: unknown })?.details === 'string' ? (error as { details: string }).details : ''
  const source = detail || message
  const jsonStart = source.indexOf('[')
  if (jsonStart < 0) return []
  try {
    const parsed = JSON.parse(source.slice(jsonStart)) as Array<Record<string, unknown>>
    return parsed.map((row) => ({
      productId: String(row.product_id ?? ''),
      variantId: row.variant_id == null ? null : String(row.variant_id),
      expected: Number(row.expected_unit_price_minor ?? 0),
      actual: Number(row.actual_unit_price_minor ?? 0),
    }))
  } catch {
    return []
  }
}

function insufficientStockMessage(error: unknown, items: CartItem[]): string | null {
  const message = error instanceof Error ? error.message : typeof (error as { message?: unknown })?.message === 'string' ? String((error as { message: string }).message) : ''
  if (!message.includes('Insufficient stock')) return null
  const fallback =
    "This shop cannot fulfill the quantity you requested because there isn't enough stock available. Please reduce the quantity or contact the seller."
  const detailRaw = (error as { details?: unknown })?.details
  if (typeof detailRaw !== 'string') return fallback
  try {
    const detail = JSON.parse(detailRaw) as Record<string, unknown>
    const wantedVariantId = detail.variant_id == null ? null : String(detail.variant_id)
    const item = items.find(
      (candidate) =>
        candidate.productId === String(detail.product_id ?? '') &&
        (candidate.variantId ?? null) === wantedVariantId,
    )
    const requested = typeof detail.requested_quantity === 'number' ? detail.requested_quantity : null
    const available = typeof detail.available_quantity === 'number' ? detail.available_quantity : null
    const subject = item
      ? `${requested ?? item.quantity} × ${cartLineLabel(item)}`
      : 'the quantity you requested'
    const availabilityText = available !== null ? ` Only ${available} available.` : ''
    return `This shop cannot fulfill ${subject} because there isn't enough stock available.${availabilityText} Please reduce the quantity or contact the seller.`
  } catch {
    return fallback
  }
}

function friendlyOrderError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof (error as { message?: unknown })?.message === 'string' ? String((error as { message: string }).message) : ''
  if (!message) return 'Could not place the order. Please try again.'
  if (message.includes('PRICE_CHANGED')) return 'Some prices changed. Review the updated prices below and confirm before placing the order.'
  if (message.includes('Insufficient stock')) return 'Some items are no longer available in the quantity you selected. Please review your cart.'
  if (message.includes('not accepting orders')) return 'This shop is not accepting orders right now.'
  if (message.includes('Valid WhatsApp number is required')) return 'Enter a valid WhatsApp number — a Kenyan number starting 07… or 01…, or an international number with country code (for example +254712345678).'
  if (message.includes('Customer name is required')) return 'Enter your name.'
  if (message.includes('Delivery details are required')) return 'Enter delivery details for a delivery order.'
  if (message.includes('does not offer delivery')) return 'This shop does not offer delivery. Choose collection if available.'
  if (message.includes('does not offer collection')) return 'This shop does not offer collection. Choose delivery if available.'
  if (message.includes('Product is not available') || message.includes('Variant is not available') || message.includes('Product not found') || message.includes('Variant not found')) {
    return 'An item in your cart is no longer available. Please review your cart and try again.'
  }
  if (message.includes('row-level security') || message.includes('permission denied')) return 'This order could not be submitted. Please try again.'
  return message
}

export function CheckoutPage() {
  const { cart, clearCart, acknowledgePrices } = useCart()
  useCartPriceReconciliation()
  const navigate = useNavigate()
  const shopSlug = cart?.shopSlug ?? ''
  const shopInfoQuery = usePublicShopCheckoutInfo(shopSlug)

  const [customerName, setCustomerName] = useState('')
  const [customerWhatsapp, setCustomerWhatsapp] = useState('')
  const [fulfillmentMethod, setFulfillmentMethod] = useState<FulfillmentMethod | ''>('')
  const [deliveryArea, setDeliveryArea] = useState('')
  const [deliveryNotes, setDeliveryNotes] = useState('')
  const [idempotencyKey] = useState(() => makeIdempotencyKey())
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [priceMismatches, setPriceMismatches] = useState<PriceMismatch[] | null>(null)
  const [priceAcknowledged, setPriceAcknowledged] = useState(false)
  const submittedRef = useRef(false)

  if (!cart || cart.items.length === 0) {
    return submittedRef.current ? null : <Navigate to="/cart" replace />
  }

  const shopInfo = shopInfoQuery.data ?? null
  const deliveryAvailable = shopInfo?.fulfillmentMethods.delivery === true
  const collectionAvailable = shopInfo?.fulfillmentMethods.collection === true
  const hasFulfillmentChoice = deliveryAvailable || collectionAvailable
  const selectedFulfillment: FulfillmentMethod | '' =
    fulfillmentMethod || (deliveryAvailable && !collectionAvailable ? 'delivery' : !deliveryAvailable && collectionAvailable ? 'collection' : '')

  const canSubmit =
    !isSubmitting &&
    Boolean(shopInfo) &&
    !shopInfo?.isExpired &&
    shopInfo?.status !== 'temporarily_closed' &&
    hasFulfillmentChoice &&
    customerName.trim().length > 0 &&
    normalizeWhatsAppNumber(customerWhatsapp) !== null &&
    Boolean(selectedFulfillment) &&
    (selectedFulfillment !== 'delivery' || deliveryArea.trim().length > 0)

  async function submit() {
    if (!cart || !shopInfo) return
    setSubmitError(null)

    const name = customerName.trim()
    const whatsapp = normalizeWhatsAppNumber(customerWhatsapp)
    if (!name) {
      setSubmitError('Enter your name.')
      return
    }
    if (!whatsapp) {
      setSubmitError('Enter a valid WhatsApp number — a Kenyan number starting 07… or 01…, or an international number with country code (for example +254712345678).')
      return
    }
    if (selectedFulfillment !== 'delivery' && selectedFulfillment !== 'collection') {
      setSubmitError('Choose a fulfillment method.')
      return
    }
    if (selectedFulfillment === 'delivery' && !deliveryArea.trim()) {
      setSubmitError('Enter a delivery area or address details.')
      return
    }
    if (!supabase) {
      setSubmitError('Service is not configured. Please try again later.')
      return
    }

    setIsSubmitting(true)
    try {
      const { data, error } = await supabase.rpc('create_order', {
        p_idempotency_key: idempotencyKey,
        p_shop_slug: cart.shopSlug,
        p_customer_name: name,
        p_customer_whatsapp: whatsapp,
        p_fulfillment_method: selectedFulfillment,
        p_delivery_details:
          selectedFulfillment === 'delivery'
            ? { area: deliveryArea.trim(), notes: deliveryNotes.trim() || null }
            : null,
        p_items: cart.items.map((item) => ({
          product_id: item.productId,
          variant_id: item.variantId,
          quantity: item.quantity,
          expected_unit_price_minor: item.unitPriceMinor,
        })),
        p_price_acknowledged: priceAcknowledged,
      })

      if (error) {
        const mismatches = parsePriceMismatches(error)
        if (mismatches) {
          setPriceMismatches(mismatches)
          setPriceAcknowledged(false)
          setSubmitError('Some prices changed since you added items to your cart. Review the updated prices below, then confirm to continue.')
          return
        }
        throw error
      }

      const row = ((data as Array<Record<string, unknown>> | null) ?? [])[0]
      if (!row) throw new Error('Order submission did not return a confirmation.')

      const confirmation: OrderConfirmation = {
        orderId: String(row.order_id),
        orderReference: String(row.order_reference),
        status: String(row.status),
        totalMinor: Number(row.total_minor),
        shopName: shopInfo.name,
        shopSlug: cart.shopSlug,
        customerName: name,
        customerWhatsapp: whatsapp,
        fulfillmentMethod: selectedFulfillment,
        deliveryArea: selectedFulfillment === 'delivery' ? deliveryArea.trim() : null,
        deliveryNotes: selectedFulfillment === 'delivery' && deliveryNotes.trim() ? deliveryNotes.trim() : null,
        items: cart.items.map((item) => {
          const unitPriceMinor =
            (priceMismatches ?? []).find(
              (mismatch) =>
                mismatch.productId === item.productId &&
                (mismatch.variantId ?? null) === (item.variantId ?? null),
            )?.actual ??
            item.pendingUnitPriceMinor ??
            item.unitPriceMinor
          return {
            lineId: item.lineId,
            title: item.title,
            variantLabel: item.variantName,
            quantity: item.quantity,
            unitPriceMinor,
            lineTotalMinor: unitPriceMinor * item.quantity,
          }
        }),
        subtotalMinor: cart.items.reduce((sum, item) => {
          const unitPriceMinor =
            (priceMismatches ?? []).find(
              (mismatch) =>
                mismatch.productId === item.productId &&
                (mismatch.variantId ?? null) === (item.variantId ?? null),
            )?.actual ??
            item.pendingUnitPriceMinor ??
            item.unitPriceMinor
          return sum + unitPriceMinor * item.quantity
        }, 0),
        submittedAt: new Date().toISOString(),
        priceAcknowledged,
        trackingToken:
          typeof row.tracking_token === 'string' && row.tracking_token !== ''
            ? row.tracking_token
            : null,
      }

      if (confirmation.trackingToken) {
        try {
          sessionStorage.setItem(
            'tokologue:last-tracking',
            JSON.stringify({ token: confirmation.trackingToken, orderReference: confirmation.orderReference }),
          )
        } catch {
          // sessionStorage unavailable (private mode); the in-session
          // confirmation link below is the fallback.
        }
      }

      submittedRef.current = true
      clearCart()
      navigate('/order/confirmation', { replace: true, state: { confirmation } })
    } catch (error) {
      const mismatches = parsePriceMismatches(error)
      if (mismatches) {
        setPriceMismatches(mismatches)
        setPriceAcknowledged(false)
      }
      setSubmitError(insufficientStockMessage(error, cart.items) ?? friendlyOrderError(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  const mismatchForLine = (productId: string, variantId: string | null) =>
    (priceMismatches ?? []).find((m) => m.productId === productId && (m.variantId ?? null) === (variantId ?? null)) ?? null

  const displayUnitPrice = (item: CartItem) =>
    mismatchForLine(item.productId, item.variantId)?.actual ??
    item.pendingUnitPriceMinor ??
    item.unitPriceMinor

  const displaySubtotal = cart.items.reduce((sum, item) => sum + displayUnitPrice(item) * item.quantity, 0)
  const pendingPriceLines = cart.items.filter(
    (item) => item.pendingUnitPriceMinor != null && item.pendingUnitPriceMinor !== item.unitPriceMinor,
  )

  return (
    <div className="mx-auto max-w-4xl">
      <Link to="/cart" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-dark hover:underline">
        <ArrowLeft size={16} aria-hidden="true" /> Back to cart
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Checkout</h1>
      <p className="mt-1 text-sm text-muted">
        Your order will be sent to <span className="font-medium text-ink">{shopInfo?.name ?? cart.shopName}</span>. You’ll confirm the final details before placing it.
      </p>

      {shopInfoQuery.isLoading ? (
        <p className="mt-6 text-sm text-muted" role="status">Loading checkout details…</p>
      ) : shopInfoQuery.isError ? (
        <p role="alert" className={`${errorClasses} mt-6`}>Could not load shop checkout details. Please try again.</p>
      ) : !shopInfo ? (
        <p role="alert" className={`${errorClasses} mt-6`}>This shop is not available for checkout.</p>
      ) : shopInfo.isExpired || shopInfo.status === 'temporarily_closed' ? (
        <div role="alert" className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          This shop is not accepting orders right now. You can still browse its products.
          <div className="mt-3">
            <Link to={publicShopPath(cart.shopSlug)} className="font-semibold underline">Back to shop</Link>
          </div>
        </div>
      ) : !hasFulfillmentChoice ? (
        <div role="alert" className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          This shop has not configured delivery or collection yet. Please contact the shop before placing an order.
          <div className="mt-3">
            <Link to={publicShopPath(cart.shopSlug)} className="font-semibold underline">Back to shop</Link>
          </div>
        </div>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
          <section className="space-y-6">
            <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
              <h2 className="text-base font-semibold text-ink">Your details</h2>
              <div className="mt-4 space-y-4">
                <div>
                  <label htmlFor="checkout-name" className={labelClasses}>Full name <span className="text-red-600">*</span></label>
                  <input id="checkout-name" className={inputClasses} value={customerName} onChange={(e) => setCustomerName(e.target.value)} autoComplete="name" required maxLength={120} />
                </div>
                <div>
                  <label htmlFor="checkout-whatsapp" className={labelClasses}>WhatsApp number <span className="text-red-600">*</span></label>
                  <input id="checkout-whatsapp" className={inputClasses} value={customerWhatsapp} onChange={(e) => setCustomerWhatsapp(e.target.value)} autoComplete="tel" inputMode="tel" placeholder="07… or +254…" required maxLength={20} />
                  <p className="mt-1 text-xs text-muted">Kenyan numbers starting 07… or 01…, or an international number with country code (e.g. +254712345678). The seller may use this number to contact you about your order.</p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
              <h2 className="text-base font-semibold text-ink">Fulfillment</h2>
              <fieldset className="mt-4 space-y-3">
                <legend className="sr-only">Fulfillment method</legend>
                {deliveryAvailable ? (
                  <label className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 ${selectedFulfillment === 'delivery' ? 'border-brand bg-brand-soft/40' : 'border-line'}`}>
                    <input type="radio" name="fulfillment" value="delivery" checked={selectedFulfillment === 'delivery'} onChange={() => { setFulfillmentMethod('delivery'); setPriceMismatches(null) }} className="mt-0.5 h-5 w-5 accent-brand" />
                    <span>
                      <span className="block text-sm font-medium text-ink">Delivery</span>
                      <span className="block text-xs text-muted">Any delivery charge is confirmed by the seller before fulfillment.</span>
                    </span>
                  </label>
                ) : null}
                {collectionAvailable ? (
                  <label className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 ${selectedFulfillment === 'collection' ? 'border-brand bg-brand-soft/40' : 'border-line'}`}>
                    <input type="radio" name="fulfillment" value="collection" checked={selectedFulfillment === 'collection'} onChange={() => { setFulfillmentMethod('collection'); setPriceMismatches(null) }} className="mt-0.5 h-5 w-5 accent-brand" />
                    <span>
                      <span className="block text-sm font-medium text-ink">Collection</span>
                      <span className="block text-xs text-muted">Collect from the seller. Collection details are arranged with the seller.</span>
                    </span>
                  </label>
                ) : null}
              </fieldset>

              {selectedFulfillment === 'delivery' ? (
                <div className="mt-4 space-y-4">
                  <div>
                    <label htmlFor="delivery-area" className={labelClasses}>Delivery area / address <span className="text-red-600">*</span></label>
                    <input id="delivery-area" className={inputClasses} value={deliveryArea} onChange={(e) => setDeliveryArea(e.target.value)} maxLength={200} required placeholder="Area, landmark, or address" />
                  </div>
                  <div>
                    <label htmlFor="delivery-notes" className={labelClasses}>Delivery notes (optional)</label>
                    <textarea id="delivery-notes" className={`${inputClasses} min-h-[96px]`} value={deliveryNotes} onChange={(e) => setDeliveryNotes(e.target.value)} maxLength={500} placeholder="Any notes for the seller" />
                  </div>
                  <p className="text-xs leading-5 text-muted">Tokologue does not arrange delivery. Delivery charges, if any, are confirmed by the seller before fulfillment.</p>
                </div>
              ) : null}
            </div>

            <div className="rounded-2xl border border-line bg-white p-5 shadow-soft">
              <h2 className="text-base font-semibold text-ink">Review items</h2>
              <ul className="mt-4 divide-y divide-line">
                {cart.items.map((item) => {
                  const mismatch = mismatchForLine(item.productId, item.variantId)
                  const unit = displayUnitPrice(item)
                  return (
                    <li key={item.lineId} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink">{cartLineLabel(item)}</p>
                          <p className="mt-0.5 text-xs text-muted">Qty {item.quantity}</p>
                          {unit !== item.unitPriceMinor ? (
                            <p className="mt-1 text-xs font-medium text-amber-800">
                              Price updated: {formatKes(mismatch?.expected ?? item.unitPriceMinor)} → {formatKes(unit)} each
                            </p>
                          ) : null}
                        </div>
                        <p className="text-sm font-semibold text-ink">{formatKes(unit * item.quantity)}</p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          </section>

          <aside className="rounded-2xl border border-line bg-white p-5 shadow-soft h-fit">
            <h2 className="text-base font-semibold text-ink">Place order</h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-muted">Subtotal</dt>
                <dd className="text-ink">{formatKes(displaySubtotal)}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-muted">Delivery fee</dt>
                <dd className="text-ink">{selectedFulfillment === 'delivery' ? 'To be confirmed by seller' : 'Not applicable'}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-t border-line pt-2">
                <dt className="font-medium text-ink">Total (items)</dt>
                <dd className="font-semibold text-ink">{formatKes(displaySubtotal)}</dd>
              </div>
            </dl>

            {selectedFulfillment === 'delivery' ? (
              <p className="mt-3 text-xs leading-5 text-muted">Delivery charges are not set in Tokologue. The seller will confirm any delivery charge before fulfillment.</p>
            ) : null}

            {((priceMismatches && priceMismatches.length > 0) || pendingPriceLines.length > 0) ? (
              <label className="mt-4 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900">
                <input
                  type="checkbox"
                  checked={priceAcknowledged}
                  onChange={(e) => {
                    setPriceAcknowledged(e.target.checked)
                    if (e.target.checked && pendingPriceLines.length > 0) {
                      acknowledgePrices()
                    }
                  }}
                  className="mt-0.5 h-5 w-5 accent-brand"
                />
                <span>I understand the prices changed and I want to continue with the updated prices.</span>
              </label>
            ) : null}

            {submitError ? <p role="alert" className={`${errorClasses} mt-4`}>{submitError}</p> : null}

            <button
              type="button"
              onClick={() => void submit()}
              disabled={
                !canSubmit ||
                ((priceMismatches !== null && priceMismatches.length > 0) || pendingPriceLines.length > 0) &&
                  !priceAcknowledged
              }
              className={`${primaryButtonClasses} mt-4`}
            >
              {isSubmitting ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Placing order…</> : <><CheckCircle2 size={16} aria-hidden="true" /> Place order</>}
            </button>
            <p className="mt-3 text-xs leading-5 text-muted">
              By placing this order, you share your name and WhatsApp number with {shopInfo.name} so they can contact you about this order. Tokologue does not process payments.
            </p>
          </aside>
        </div>
      )}
    </div>
  )
}
