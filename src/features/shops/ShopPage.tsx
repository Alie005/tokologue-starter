import { Outlet, useParams } from 'react-router-dom'
import { Breadcrumbs } from '../../components/ui/Breadcrumbs'
import { ErrorState } from '../../components/feedback/ErrorState'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { Tabs } from '../../components/ui/Tabs'
import { shopStatusDescriptions, shopStatusLabels } from '../../lib/copy'
import { useShop } from './useShops'

export function ShopPage() {
  const { shopId = '' } = useParams()
  const shopQuery = useShop(shopId)
  const shop = shopQuery.data ?? null

  if (shopQuery.isLoading) {
    return (
      <div role="status" aria-label="Loading shop" className="space-y-3">
        <div className="h-9 w-2/3 animate-tk-pulse rounded-lg bg-line" aria-hidden="true" />
        <div className="h-11 w-full animate-tk-pulse rounded-lg bg-line" aria-hidden="true" />
        <div className="h-40 w-full animate-tk-pulse rounded-2xl bg-line" aria-hidden="true" />
      </div>
    )
  }

  if (shopQuery.isError || !shop) {
    return (
      <div className="mx-auto max-w-md py-6">
        <ErrorState
          title="Shop not found"
          message="This shop was not found, or you do not have permission to access it."
          onRetry={() => void shopQuery.refetch()}
        />
      </div>
    )
  }

  const base = `/workspace/shops/${shop.id}`

  return (
    <div>
      <PageHeader
        title={shop.name}
        description={shopStatusDescriptions[shop.status]}
        badge={<StatusBadge kind="shop" status={shop.status} />}
        breadcrumbs={(
          <Breadcrumbs
            items={[
              { label: 'Home', href: '/workspace' },
              { label: 'Shops', href: '/workspace/shops' },
              { label: shop.name },
            ]}
          />
        )}
      />

      <section className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="shop-header-explanation">
        <h2 id="shop-header-explanation" className="sr-only">Shop visibility</h2>
        <div className="flex items-start gap-3">
          <span className="shrink-0 mt-0.5 text-brand">•</span>
          <div>
            <p className="text-sm font-semibold text-ink">{shopStatusLabels[shop.status]}</p>
            <p className="mt-0.5 text-sm leading-5 text-muted">{shopStatusDescriptions[shop.status]}</p>
          </div>
        </div>
      </section>

      {shop.status === 'suspended' ? (
        <p role="alert" className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-medium text-red-800">
          This shop was suspended by Tokologue moderation. Its settings are read-only here.
        </p>
      ) : null}

      <Tabs
        label="Shop sections"
        tabs={[
          { label: 'Overview', href: base, end: true },
          { label: 'Products', href: `${base}/products` },
          { label: 'Orders', href: `${base}/orders` },
          { label: 'Details', href: `${base}/details` },
          { label: 'Visibility', href: `${base}/visibility` },
        ]}
      />

      <div className="pt-6">
        <Outlet />
      </div>
    </div>
  )
}
