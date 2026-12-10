import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { useToast } from '../../components/feedback/toast-context'
import { formatKes } from './money'
import { ProductForm, type ProductFormValues } from './ProductForm'
import { getProductErrorMessage } from './productErrors'
import type { ProductPageContext } from './ProductDetailPage'
import { useShopCategories, usePlatformCategories } from './useCategories'
import { useUpdateProduct } from './useProducts'

export function ProductDetailsTab() {
  const { product } = useOutletContext<ProductPageContext>()
  const toast = useToast()
  const platformCategoriesQuery = usePlatformCategories()
  const shopCategoriesQuery = useShopCategories(product.shopId)
  const updateProduct = useUpdateProduct()
  const [isDirty, setIsDirty] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    if (!isDirty) return
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [isDirty])

  const handleSave = async (values: ProductFormValues) => {
    setSaveError(null)
    try {
      await updateProduct.mutateAsync({ productId: product.id, ...values })
      setIsDirty(false)
      toast.success('Product saved.')
    } catch (mutationError) {
      setSaveError(getProductErrorMessage(mutationError, 'Could not save this product.'))
    }
  }

  if (product.status === 'deleted') {
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
        This product has been deleted. It is no longer available to shoppers or in your catalogue, but its
        record is retained for historical accuracy. Deleted products cannot be restored.
      </p>
    )
  }

  return (
    <section aria-labelledby="edit-product-heading">
      <h2 id="edit-product-heading" className="mb-4 text-lg font-semibold">Product details</h2>
      {isDirty ? (
        <p role="status" className="mb-3 text-xs font-medium text-amber-800">You have unsaved changes.</p>
      ) : null}
      <ProductForm
        key={`${product.id}-${product.updatedAt}`}
        platformCategories={platformCategoriesQuery.data ?? []}
        shopCategories={shopCategoriesQuery.data ?? []}
        initial={product}
        submitLabel="Save changes"
        isSaving={updateProduct.isPending}
        error={saveError}
        onSubmit={(values) => void handleSave(values)}
        onDirtyChange={setIsDirty}
      />
      <dl className="mt-5 grid gap-2 border-t border-line pt-4 text-xs text-muted sm:grid-cols-3">
        <div>
          <dt className="font-semibold text-ink">Created</dt>
          <dd>{new Date(product.createdAt).toLocaleString()}</dd>
        </div>
        <div>
          <dt className="font-semibold text-ink">First published</dt>
          <dd>{product.publishedAt ? new Date(product.publishedAt).toLocaleString() : 'Not published yet'}</dd>
        </div>
        <div>
          <dt className="font-semibold text-ink">Price</dt>
          <dd>{formatKes(product.priceMinor)} ({product.currency})</dd>
        </div>
      </dl>
    </section>
  )
}
