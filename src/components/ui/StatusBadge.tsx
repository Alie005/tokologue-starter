import { orderStatusLabels, productStatusLabels, shopStatusLabels } from '../../lib/copy'
import type { ProductStatus } from '../../features/products/types'
import type { ShopStatus } from '../../features/shops/useShops'
import type { OrderStatus } from '../../features/orders/sellerOrders'

type BadgeStatus = ShopStatus | ProductStatus | OrderStatus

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

const orderStatusClasses: Record<OrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-800',
  accepted: 'bg-brand-soft text-brand-dark',
  rejected: 'bg-red-50 text-red-700',
  processing: 'bg-blue-50 text-blue-800',
  ready_for_collection: 'bg-blue-50 text-blue-800',
  out_for_delivery: 'bg-blue-50 text-blue-800',
  completed: 'bg-slate-100 text-slate-700',
  cancelled: 'bg-slate-100 text-slate-500',
  cancellation_requested: 'bg-red-50 text-red-700',
}

interface StatusBadgeProps {
  status: BadgeStatus
  kind: 'shop' | 'product' | 'order'
}

export function StatusBadge({ status, kind }: StatusBadgeProps) {
  const label =
    kind === 'shop'
      ? shopStatusLabels[status as ShopStatus]
      : kind === 'product'
        ? productStatusLabels[status as ProductStatus]
        : orderStatusLabels[status as OrderStatus]
  const classes =
    kind === 'shop'
      ? shopStatusClasses[status as ShopStatus]
      : kind === 'product'
        ? productStatusClasses[status as ProductStatus]
        : orderStatusClasses[status as OrderStatus]
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-semibold ${classes}`}>
      {label}
    </span>
  )
}
