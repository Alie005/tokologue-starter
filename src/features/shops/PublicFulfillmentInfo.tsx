import { usePublicShopCheckoutInfo } from '../checkout/useCheckout'

export function PublicFulfillmentInfo({ slug, tone = 'light' }: { slug: string; tone?: 'light' | 'dark' }) {
  const checkoutInfoQuery = usePublicShopCheckoutInfo(slug)
  const methods = checkoutInfoQuery.data?.fulfillmentMethods

  if (!methods || (!methods.delivery && !methods.collection)) {
    return null
  }

  const pillClasses =
    tone === 'dark'
      ? 'border border-white/40 bg-white/10 text-white'
      : 'border border-line bg-brand-soft text-brand-dark'

  return (
    <p className="flex flex-wrap items-center gap-2 text-xs font-semibold" aria-label="Fulfillment options">
      {methods.delivery ? (
        <span className={`rounded-full px-2.5 py-1 ${pillClasses}`}>
          Seller arranges delivery
        </span>
      ) : null}
      {methods.collection ? (
        <span className={`rounded-full px-2.5 py-1 ${pillClasses}`}>
          Collect from shop
        </span>
      ) : null}
    </p>
  )
}
