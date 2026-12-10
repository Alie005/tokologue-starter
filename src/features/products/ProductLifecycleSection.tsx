import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/feedback/toast-context'
import { supabase } from '../../lib/supabase'
import { PRODUCT_IMAGE_BUCKET } from './imageFiles'
import { getProductErrorMessage } from './productErrors'
import { useDeleteProduct, useProductImages, useSetProductStatus } from './useProducts'
import type { ProductRecord, ProductStatus } from './types'

interface ProductLifecycleSectionProps {
  product: ProductRecord
  shopIsPublished: boolean
}

type ConfirmKind = 'publish' | 'archive' | 'delete' | null

const secondaryButtonClasses =
  'inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 py-2.5 text-base font-semibold text-ink transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm'

export function ProductLifecycleSection({ product, shopIsPublished }: ProductLifecycleSectionProps) {
  const navigate = useNavigate()
  const { shopId: paramShopId = '' } = useParams()
  const toast = useToast()
  const setStatus = useSetProductStatus()
  const deleteProduct = useDeleteProduct()
  const imagesQuery = useProductImages(product.id)

  const [confirming, setConfirming] = useState<ConfirmKind>(null)

  const isPending = setStatus.isPending || deleteProduct.isPending

  const runStatus = async (status: ProductStatus, successMessage: string) => {
    try {
      await setStatus.mutateAsync({ productId: product.id, status })
      setConfirming(null)
      toast.success(successMessage)
    } catch (mutationError) {
      toast.error(getProductErrorMessage(mutationError, 'Could not change this product status.'))
    }
  }

  const handleDelete = async () => {
    try {
      const paths = (imagesQuery.data ?? []).map((image) => image.storagePath)
      await deleteProduct.mutateAsync({ productId: product.id })
      if (supabase && paths.length > 0) {
        try {
          await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove(paths)
        } catch {
          // Product is already soft-deleted; leftover private objects are unreachable.
        }
      }
      toast.success(`${product.title} deleted.`)
      navigate(paramShopId ? `/workspace/shops/${paramShopId}/products` : `/workspace/products?shopId=${product.shopId}`, { replace: true })
    } catch (mutationError) {
      toast.error(getProductErrorMessage(mutationError, 'Could not delete this product.'))
    }
  }

  const dialogCopy: Record<Exclude<ConfirmKind, null>, { title: string; description: string; confirmLabel: string; variant: 'primary' | 'danger'; run: () => void }> = {
    publish: {
      title: `Publish “${product.title}”?`,
      description: 'It will appear in this shop’s public catalogue while the shop is Published.',
      confirmLabel: setStatus.isPending ? 'Publishing…' : 'Publish product',
      variant: 'primary',
      run: () => void runStatus('published', 'Product published.'),
    },
    archive: {
      title: `Archive “${product.title}”?`,
      description: 'It will disappear from public views but remain in your catalogue management. Restoring returns it to Draft.',
      confirmLabel: setStatus.isPending ? 'Archiving…' : 'Archive product',
      variant: 'primary',
      run: () => void runStatus('archived', 'Product archived.'),
    },
    delete: {
      title: `Delete “${product.title}”?`,
      description: 'It will disappear permanently from public views. Historical order records keep their original product information. This cannot be undone.',
      confirmLabel: deleteProduct.isPending ? 'Deleting…' : 'Delete product',
      variant: 'danger',
      run: () => void handleDelete(),
    },
  }

  const dialog = confirming ? dialogCopy[confirming] : null

  return (
    <section aria-labelledby="lifecycle-heading">
      <h2 id="lifecycle-heading" className="text-lg font-semibold">Visibility and lifecycle</h2>
      <p className="mt-1 text-sm text-muted">
        Hiding removes a product from shoppers without deleting it. Archiving also removes it from public
        views but keeps it manageable here; restoring returns it to Draft.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {product.status === 'draft' ? (
          <span className="inline-flex flex-col">
            <button type="button" onClick={() => setConfirming('publish')} disabled={!shopIsPublished} className="inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2.5 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm">
              Publish product
            </button>
            {!shopIsPublished ? (
              <span className="mt-1 text-xs text-muted">Publish this shop first to publish products.</span>
            ) : null}
          </span>
        ) : null}
        {product.status === 'published' ? (
          <button type="button" onClick={() => void runStatus('hidden', 'Product hidden.')} disabled={isPending} className={secondaryButtonClasses}>
            Hide product
          </button>
        ) : null}
        {product.status === 'hidden' ? (
          <span className="inline-flex flex-col">
            <button type="button" onClick={() => void runStatus('published', 'Product published.')} disabled={!shopIsPublished || isPending} className="inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2.5 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark disabled:opacity-50 sm:text-sm">
              Unhide (publish)
            </button>
            {!shopIsPublished ? (
              <span className="mt-1 text-xs text-muted">Publish this shop first to publish products.</span>
            ) : null}
          </span>
        ) : null}
        {product.status === 'archived' ? (
          <button type="button" onClick={() => void runStatus('draft', 'Product restored to Draft.')} disabled={isPending} className={secondaryButtonClasses}>
            Restore to draft
          </button>
        ) : null}
        {product.status !== 'archived' ? (
          <button type="button" onClick={() => setConfirming('archive')} disabled={isPending} className={secondaryButtonClasses}>
            Archive product
          </button>
        ) : null}
        <button type="button" onClick={() => setConfirming('delete')} disabled={isPending} className="inline-flex min-h-11 items-center rounded-xl border border-red-200 bg-white px-4 py-2.5 text-base font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50 sm:text-sm">
          Delete product
        </button>
      </div>

      {dialog ? (
        <ConfirmDialog
          open={confirming !== null}
          title={dialog.title}
          description={dialog.description}
          confirmLabel={dialog.confirmLabel}
          variant={dialog.variant}
          isPending={isPending}
          onConfirm={dialog.run}
          onCancel={() => { if (!isPending) setConfirming(null) }}
        />
      ) : null}
    </section>
  )
}
