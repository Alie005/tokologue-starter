import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ShoppingBag, Trash2 } from 'lucide-react'
import { formatKes } from '../products/money'
import { publicShopPath } from '../shops/publicShopUrl'
import { cartLineLabel } from './cart'
import { useCart } from './cartContext'
import { useCartPriceReconciliation } from './useCartPriceReconciliation'

function QuantityInput({
  label,
  quantity,
  onCommit,
}: {
  label: string
  quantity: number
  onCommit: (quantity: number) => void
}) {
  const [draft, setDraft] = useState(String(quantity))
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()

  useEffect(() => {
    setDraft(String(quantity))
    setError(null)
  }, [quantity])

  function commit() {
    const trimmed = draft.trim()
    if (/^\d+$/.test(trimmed)) {
      const next = Number(trimmed)
      if (Number.isSafeInteger(next) && next >= 1) {
        setError(null)
        if (next !== quantity) onCommit(next)
        return
      }
    }
    setError('Enter a whole number of 1 or more.')
    setDraft(String(quantity))
  }

  return (
    <div className="flex flex-col gap-1">
      <input
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={draft}
        aria-label={`Quantity for ${label}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => {
          setDraft(event.target.value)
          setError(null)
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
            event.currentTarget.blur()
          }
        }}
        className="min-h-11 w-20 rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
      />
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function CartPage() {
  const { cart, summary, setQuantity, removeItem, clearCart, acknowledgePrices } = useCart()
  useCartPriceReconciliation()

  if (!cart || cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Cart</h1>
        <section className="mt-6 rounded-2xl border border-line bg-white p-8 text-center shadow-soft">
          <ShoppingBag size={32} className="mx-auto text-muted" aria-hidden="true" />
          <p className="mt-3 text-base font-medium text-ink">Your cart is empty</p>
          <p className="mt-1 text-sm text-muted">Browse products and add items when you are ready.</p>
          <Link to="/discover?tab=products" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">
            Discover products
          </Link>
        </section>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-4xl">
      <Link to={publicShopPath(cart.shopSlug)} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-dark hover:underline">
        <ArrowLeft size={16} aria-hidden="true" /> Back to {cart.shopName}
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Cart</h1>
          <p className="mt-1 text-sm text-muted">
            From <Link to={publicShopPath(cart.shopSlug)} className="font-semibold text-brand-dark hover:underline">{cart.shopName}</Link>. One shop per order.
          </p>
        </div>
        <button type="button" onClick={clearCart} className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas">
          Clear cart
        </button>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <section aria-label="Cart items" className="rounded-2xl border border-line bg-white shadow-soft">
          <ul className="divide-y divide-line">
            {cart.items.map((item) => (
              <li key={item.lineId} className="p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink">{cartLineLabel(item)}</p>
                    <p className="mt-1 text-sm text-muted">
                      {formatKes(item.pendingUnitPriceMinor ?? item.unitPriceMinor)} each
                    </p>
                    {item.pendingUnitPriceMinor != null ? (
                      <div className="mt-1">
                        <p className="text-xs font-medium text-amber-800">
                          Price changed: {formatKes(item.unitPriceMinor)} →{' '}
                          {formatKes(item.pendingUnitPriceMinor)} each
                        </p>
                        <button
                          type="button"
                          onClick={() => acknowledgePrices([item.lineId])}
                          className="mt-1 inline-flex min-h-11 items-center text-xs font-semibold text-brand-dark hover:underline"
                        >
                          Acknowledge new price
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-3">
                    <QuantityInput
                      label={cartLineLabel(item)}
                      quantity={item.quantity}
                      onCommit={(quantity) => setQuantity(item.lineId, quantity)}
                    />
                    <p className="w-24 text-right text-sm font-semibold text-ink">
                      {formatKes((item.pendingUnitPriceMinor ?? item.unitPriceMinor) * item.quantity)}
                    </p>
                    <button
                      type="button"
                      onClick={() => removeItem(item.lineId)}
                      aria-label={`Remove ${cartLineLabel(item)}`}
                      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line text-muted hover:bg-canvas hover:text-red-700"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <aside className="rounded-2xl border border-line bg-white p-5 shadow-soft h-fit">
          <h2 className="text-base font-semibold text-ink">Order summary</h2>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted">Items</dt>
              <dd className="text-ink">{summary.itemCount}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-line pt-2">
              <dt className="font-medium text-ink">Subtotal</dt>
              <dd className="font-semibold text-ink">{formatKes(summary.subtotalMinor)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs leading-5 text-muted">
            Prices and availability are confirmed at checkout. Tokologue does not process payments or arrange delivery.
          </p>
          <Link
            to="/checkout"
            className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Continue to checkout
          </Link>
        </aside>
      </div>
    </div>
  )
}
