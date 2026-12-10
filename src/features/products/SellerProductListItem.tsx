import { Link } from 'react-router-dom'
import { ImageOff } from 'lucide-react'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { formatKes } from './money'
import type { CatalogueProduct } from './types'

interface SellerProductItemProps {
  product: CatalogueProduct
  href: string
  imageUrl?: string
}

export function SellerProductCard({ product, href, imageUrl }: SellerProductItemProps) {
  return (
    <li className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
      <Link to={href} className="block">
        <div className="aspect-[4/3] bg-canvas">
          {imageUrl ? (
            <img src={imageUrl} alt={product.title} className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <div className="flex h-full items-center justify-center text-muted">
              <ImageOff size={28} aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="p-4">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-semibold text-ink">{product.title}</h3>
            <StatusBadge kind="product" status={product.status} />
          </div>
          <p className="mt-1 text-sm font-medium text-brand-dark">{formatKes(product.priceMinor)}</p>
          <p className="mt-1 text-xs text-muted">
            {[product.shopCategoryName, product.platformCategoryName].filter(Boolean).join(' · ') || 'No category'}
          </p>
          <p className="mt-2 text-xs text-muted">
            {product.imageCount} {product.imageCount === 1 ? 'image' : 'images'} ·{' '}
            {product.variantCount} {product.variantCount === 1 ? 'variant' : 'variants'}
          </p>
        </div>
      </Link>
    </li>
  )
}

export function SellerProductRow({ product, href, imageUrl }: SellerProductItemProps) {
  return (
    <li>
      <Link to={href} className="flex items-center gap-4 px-4 py-3 hover:bg-canvas">
        <span className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-canvas">
          {imageUrl ? (
            <img src={imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <span className="flex h-full items-center justify-center text-muted"><ImageOff size={18} aria-hidden="true" /></span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-ink">{product.title}</span>
          <span className="block text-xs text-muted">
            {[product.shopCategoryName, product.platformCategoryName].filter(Boolean).join(' · ') || 'No category'}
            {' · '}{product.imageCount} images · {product.variantCount} variants
          </span>
        </span>
        <span className="shrink-0 text-sm font-medium text-brand-dark">{formatKes(product.priceMinor)}</span>
        <StatusBadge kind="product" status={product.status} />
      </Link>
    </li>
  )
}
