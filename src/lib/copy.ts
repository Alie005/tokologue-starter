import type { ShopStatus } from '../features/shops/useShops'
import type { ProductStatus } from '../features/products/types'

export const shopStatusLabels: Record<ShopStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  unlisted: 'Unlisted',
  temporarily_closed: 'Temporarily closed',
  suspended: 'Suspended',
  deleted: 'Deleted',
}

export const shopStatusDescriptions: Record<ShopStatus, string> = {
  draft: 'Not public yet — only you can see this shop.',
  published: 'Visible to customers in discovery and by link.',
  unlisted: 'Hidden from search; the shop link still works.',
  temporarily_closed: 'Customers can browse but cannot order.',
  suspended: 'Suspended by Tokologue. Contact support if you think this is a mistake.',
  deleted: 'Removed from your shops and from customers’ view.',
}

export const productStatusLabels: Record<ProductStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  hidden: 'Hidden',
  archived: 'Archived',
  deleted: 'Deleted',
}

export const productStatusDescriptions: Record<ProductStatus, string> = {
  draft: 'Customers cannot see drafts.',
  published: 'Visible to customers in this shop.',
  hidden: 'Hidden from customers. It stays in your catalogue.',
  archived: 'Not shown to customers. You can restore it to Draft.',
  deleted: 'Removed. Historical order records keep their original product details.',
}
