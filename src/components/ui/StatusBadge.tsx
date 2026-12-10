import { productStatusLabels, shopStatusLabels } from '../../lib/copy'
import type { ProductStatus } from '../../features/products/types'
import type { ShopStatus } from '../../features/shops/useShops'

type BadgeStatus = ShopStatus | ProductStatus

const shopStatusClasses: Record<ShopStatus, string> = {
  draft: 'bg-slate-100 text-slate-700',
  published: 'bg-brand-soft text-brand-dark',
  unlisted: 'bg-amber-50 text-amber-800',
  temporarily_closed: 'bg-amber-50 text-amber-800',
  suspended: 'bg-red-50 text-red-700',
  deleted: 'bg-slate-100 text-slate-500',
}

const productStatusClasses: Record<ProductStatus, string> = {
  draft: 'bg-slate-100 text-slate-700',
  published: 'bg-brand-soft text-brand-dark',
  hidden: 'bg-amber-50 text-amber-800',
  archived: 'bg-slate-100 text-slate-500',
  deleted: 'bg-slate-100 text-slate-500',
}

interface StatusBadgeProps {
  status: BadgeStatus
  kind: 'shop' | 'product'
}

export function StatusBadge({ status, kind }: StatusBadgeProps) {
  const label = kind === 'shop' ? shopStatusLabels[status as ShopStatus] : productStatusLabels[status as ProductStatus]
  const classes = kind === 'shop' ? shopStatusClasses[status as ShopStatus] : productStatusClasses[status as ProductStatus]
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold ${classes}`}>
      {label}
    </span>
  )
}
