import { Navigate, Outlet, useParams } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { ErrorState } from '../../components/feedback/ErrorState'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { Tabs } from '../../components/ui/Tabs'
import { errorClasses } from '../auth/styles'
import { useShop } from '../shops/useShops'
import { getProductErrorMessage } from './productErrors'
import { useProduct } from './useProducts'
import type { ProductRecord } from './types'
import type { ShopRecord } from '../shops/useShops'

export interface ProductPageContext {
  product: ProductRecord
  shop: ShopRecord | null
  shopIsPublished: boolean
}

export function ProductDetailPage() {
  const { productId = '', shopId: paramShopId = '' } = useParams()
  const productQuery = useProduct(productId)
  const product = productQuery.data ?? null
  const shopQuery = useShop(product?.shopId ?? '')

  const productsHref = paramShopId
    ? `/workspace/shops/${paramShopId}/products`
    : product
      ? `/workspace/products?shopId=${product.shopId}`
      : '/workspace/products'

  if (productQuery.isLoading) {
    return (
      <div className="mx-auto w-full max-w-4xl" role="status" aria-label="Loading product">
        <div className="h-9 w-2/3 animate-tk-pulse rounded-lg bg-line" aria-hidden="true" />
        <div className="mt-4 h-11 w-full animate-tk-pulse rounded-lg bg-line" aria-hidden="true" />
        <div className="mt-4 h-56 w-full animate-tk-pulse rounded-2xl bg-line" aria-hidden="true" />
      </div>
    )
  }

  if (productQuery.isError || !product) {
    return (
      <div className="mx-auto w-full max-w-4xl">
        <Breadcrumbs items={[{ label: 'Home', href: '/workspace' }, { label: 'Products', href: productsHref }, { label: 'Product unavailable' }]} />
        <div className="mt-4">
          <ErrorState
            title="Product unavailable"
            message={
              productQuery.isError
                ? getProductErrorMessage(productQuery.error)
                : 'This product was not found, or you do not have permission to access it.'
            }
            onRetry={() => void productQuery.refetch()}
          />
        </div>
      </div>
    )
  }

  const shop = shopQuery.data ?? null
  const shopIsPublished = shop?.status === 'published'
  const isDeleted = product.status === 'deleted'
  const base = `/workspace/shops/${product.shopId}/products/${product.id}`

  return (
    <div className="mx-auto w-full max-w-4xl">
      <Breadcrumbs
        items={[
          { label: 'Home', href: '/workspace' },
          { label: 'Shops', href: '/workspace/shops' },
          { label: shop?.name ?? 'Shop', href: `/workspace/shops/${product.shopId}` },
          { label: 'Products', href: `/workspace/shops/${product.shopId}/products` },
          { label: product.title },
        ]}
      />

      <div className="mt-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0">
          <h1 className="truncate text-3xl font-semibold tracking-tight">{product.title}</h1>
          <p className="mt-1 text-sm text-muted">
            in {shop ? shop.name : 'your shop'}
            {shop ? ` · Shop: ${shop.status.replace('_', ' ')}` : ''}
          </p>
        </div>
        <StatusBadge kind="product" status={product.status} />
      </div>

      {isDeleted ? (
        <p role="alert" className={`${errorClasses} mt-4`}>
          This product has been deleted. It is no longer available to shoppers or in your catalogue, but its
          record is retained for historical accuracy. Deleted products cannot be restored.
        </p>
      ) : null}
      {!shopIsPublished && !isDeleted ? (
        <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This product’s shop is not Published, so the product cannot be published or shown to shoppers
          until the shop is published.
        </p>
      ) : null}

      <div className="mt-6">
        <Tabs
          label="Product sections"
          tabs={[
            { label: 'Details', href: `${base}/details` },
            { label: 'Photos', href: `${base}/photos` },
            { label: 'Options', href: `${base}/options` },
            { label: 'Inventory', href: `${base}/inventory` },
            { label: 'Visibility', href: `${base}/visibility` },
          ]}
        />
      </div>

      <div className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6">
        <Outlet context={{ product, shop, shopIsPublished } satisfies ProductPageContext} />
      </div>
    </div>
  )
}

export function ProductIndexRedirect() {
  return <Navigate to="details" replace />
}
