import { useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { CheckCircle2, Copy, Link2, MessageCircle } from 'lucide-react'
import { formatKes } from '../products/money'
import { publicShopPath } from '../shops/publicShopUrl'
import { buildTrackingUrl } from '../tracking/tracking'
import type { OrderConfirmation } from './types'

function isConfirmation(value: unknown): value is OrderConfirmation {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return typeof v.orderReference === 'string' && typeof v.shopSlug === 'string' && Array.isArray(v.items)
}

function sessionTrackingToken(): string | null {
  try {
    const raw = sessionStorage.getItem('tokologue:last-tracking')
    if (!raw) return null
    const parsed = JSON.parse(raw) as { token?: unknown }
    return typeof parsed.token === 'string' && parsed.token !== '' ? parsed.token : null
  } catch {
    return null
  }
}

export function OrderConfirmationPage() {
  const location = useLocation()
  const [copied, setCopied] = useState(false)
  const state = (location.state as { confirmation?: unknown } | null)?.confirmation
  const confirmation = isConfirmation(state) ? state : null
  const trackingToken =
    confirmation?.trackingToken && confirmation.trackingToken !== ''
      ? confirmation.trackingToken
      : sessionTrackingToken()
  const trackingUrl = trackingToken ? buildTrackingUrl(trackingToken) : null

  if (!confirmation && !trackingUrl) {
    return <Navigate to="/discover" replace />
  }

  if (!confirmation && trackingUrl) {
    return (
      <div className="mx-auto max-w-3xl">
        <section className="rounded-2xl border border-line bg-white p-6 shadow-soft md:p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Your order tracking link</h1>
          <p className="mt-2 text-sm text-muted">
            Use this private link to follow your most recent order. Keep it safe — anyone with the
            link can see this order&apos;s status.
          </p>
          <p className="mt-4 break-all rounded-xl bg-canvas px-4 py-3 text-sm">{trackingUrl}</p>
          <Link
            to={`/track/${encodeURIComponent(trackingToken ?? '')}`}
            className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Track my order
          </Link>
        </section>
      </div>
    )
  }

  if (!confirmation) return null

  async function copyTrackingUrl() {
    if (!trackingUrl) return
    try {
      await navigator.clipboard.writeText(trackingUrl)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <section className="rounded-2xl border border-line bg-white p-6 shadow-soft md:p-8">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-green-100 text-green-700">
            <CheckCircle2 size={22} aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-dark">Order submitted</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Your order has been sent</h1>
            <p className="mt-2 text-sm text-muted">
              Your order reference is <span className="font-semibold text-ink">{confirmation.orderReference}</span>. Keep it for your records.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 rounded-2xl bg-canvas p-4 text-sm sm:grid-cols-2">
          <div>
            <p className="text-muted">Shop</p>
            <p className="mt-1 font-medium text-ink">{confirmation.shopName}</p>
          </div>
          <div>
            <p className="text-muted">Status</p>
            <p className="mt-1 font-medium text-ink capitalize">{confirmation.status}</p>
          </div>
          <div>
            <p className="text-muted">Name</p>
            <p className="mt-1 font-medium text-ink">{confirmation.customerName}</p>
          </div>
          <div>
            <p className="text-muted">WhatsApp</p>
            <p className="mt-1 font-medium text-ink">{confirmation.customerWhatsapp}</p>
          </div>
          <div className="sm:col-span-2">
            <p className="text-muted">Fulfillment</p>
            <p className="mt-1 font-medium text-ink">
              {confirmation.fulfillmentMethod === 'delivery' ? 'Delivery' : 'Collection'}
              {confirmation.deliveryArea ? ` — ${confirmation.deliveryArea}` : ''}
            </p>
            {confirmation.deliveryNotes ? <p className="mt-1 text-muted">{confirmation.deliveryNotes}</p> : null}
          </div>
        </div>

        <h2 className="mt-6 text-base font-semibold text-ink">Items</h2>
        <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
          {confirmation.items.map((item) => (
            <li key={item.lineId} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
              <div>
                <p className="font-medium text-ink">{item.title}{item.variantLabel ? ` — ${item.variantLabel}` : ''}</p>
                <p className="text-muted">Qty {item.quantity} × {formatKes(item.unitPriceMinor)}</p>
              </div>
              <p className="font-semibold text-ink">{formatKes(item.lineTotalMinor)}</p>
            </li>
          ))}
        </ul>

        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted">Subtotal</dt>
            <dd className="text-ink">{formatKes(confirmation.subtotalMinor)}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted">Delivery fee</dt>
            <dd className="text-ink">{confirmation.fulfillmentMethod === 'delivery' ? 'To be confirmed by seller' : 'Not applicable'}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-line pt-2">
            <dt className="font-medium text-ink">Total (items)</dt>
            <dd className="font-semibold text-ink">{formatKes(confirmation.totalMinor)}</dd>
          </div>
        </dl>

        {trackingUrl ? (
          <div className="mt-6 rounded-xl border border-brand/30 bg-brand/5 px-4 py-3 text-sm text-ink">
            <p className="flex items-center gap-2 font-medium">
              <Link2 size={16} className="shrink-0" aria-hidden="true" />
              Track your order
            </p>
            <p className="mt-1 leading-6 text-muted">
              Save this private link to follow your order status without an account. Anyone with
              the link can see this order, so keep it to yourself.
            </p>
            <p className="mt-2 break-all rounded-lg bg-white px-3 py-2 text-xs">{trackingUrl}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link
                to={`/track/${encodeURIComponent(trackingToken ?? '')}`}
                className="inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
              >
                Open tracking page
              </Link>
              <button
                type="button"
                onClick={() => void copyTrackingUrl()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas"
              >
                <Copy size={16} aria-hidden="true" />
                {copied ? 'Link copied' : 'Copy link'}
              </button>
            </div>
          </div>
        ) : null}

        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">What happens next</p>
          <p className="mt-1 leading-6">
            The seller has received your order details. They may contact you on WhatsApp to confirm availability, delivery/collection, and any delivery charge before fulfillment. Tokologue does not process payments or arrange delivery.
          </p>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link to={publicShopPath(confirmation.shopSlug)} className="inline-flex min-h-11 items-center rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">
            Back to shop
          </Link>
          <Link to="/discover" className="inline-flex min-h-11 items-center rounded-xl border border-line px-5 py-2.5 text-sm font-semibold text-ink hover:bg-canvas">
            Continue browsing
          </Link>
        </div>

        <p className="mt-6 flex items-start gap-2 text-xs leading-5 text-muted">
          <MessageCircle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          This confirmation is shown only now. If you leave this page, use your order reference when contacting the seller.
        </p>
      </section>
    </div>
  )
}
