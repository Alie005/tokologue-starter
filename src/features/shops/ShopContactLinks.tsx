import { Globe, Instagram, Facebook, MessageCircle } from 'lucide-react'
import { getSocialLinkHref, socialLinkFields } from './socialLinks'
import type { PublicShopRecord } from './useShops'

const FIELD_ICONS: Record<string, typeof Instagram> = {
  instagram: Instagram,
  whatsapp: MessageCircle,
  facebook: Facebook,
  website: Globe,
}

export function shopContactLinks(shop: PublicShopRecord) {
  return socialLinkFields.flatMap(({ key, label }) => {
    const value = shop.socialLinks[key]
    const href = typeof value === 'string' ? getSocialLinkHref(key, value) : null
    return href ? [{ key, label, href }] : []
  })
}

export function ShopContactLinks({ shop, heading = 'Contact this shop' }: { shop: PublicShopRecord; heading?: string }) {
  const links = shopContactLinks(shop)
  if (links.length === 0) return null

  return (
    <div className="flex flex-col items-center">
      <h2 className="mb-3 text-sm font-semibold text-ink">{heading}</h2>
      <div className="flex flex-wrap justify-center gap-2">
        {links.map(({ key, label, href }) => {
          const Icon = FIELD_ICONS[key]
          return (
            <a
              key={key}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-medium text-brand-dark transition hover:bg-canvas"
            >
              {Icon ? <Icon size={16} aria-hidden="true" /> : null}
              {label}
            </a>
          )
        })}
      </div>
    </div>
  )
}
