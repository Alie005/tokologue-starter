import { useState } from 'react'
import { Plus } from 'lucide-react'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/feedback/toast-context'
import { errorClasses } from '../auth/styles'
import { formatKes } from './money'
import { getProductErrorMessage } from './productErrors'
import { CataloguePagination } from './CataloguePagination'
import { VariantForm } from './VariantForm'
import {
  useCreateVariant,
  useDeleteVariant,
  useProductVariants,
  useUpdateVariant,
  type VariantInput,
} from './useProducts'
import type { ProductRecord, ProductVariantRecord } from './types'

const PAGE_SIZE = 3

interface ProductVariantsSectionProps {
  product: ProductRecord
}

export function ProductVariantsSection({ product }: ProductVariantsSectionProps) {
  const toast = useToast()
  const variantsQuery = useProductVariants(product.id)
  const variants = variantsQuery.data ?? []
  const createVariant = useCreateVariant()
  const updateVariant = useUpdateVariant()
  const deleteVariant = useDeleteVariant()

  const [page, setPage] = useState(0)
  const [editingVariant, setEditingVariant] = useState<ProductVariantRecord | null>(null)
  const [variantError, setVariantError] = useState<string | null>(null)
  const [deletingVariant, setDeletingVariant] = useState<ProductVariantRecord | null>(null)
  const isDeleted = product.status === 'deleted'

  const totalCount = variants.length
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const pageVariants = variants.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const handleCreateVariant = async (input: VariantInput) => {
    setVariantError(null)
    try {
      await createVariant.mutateAsync(input)
      toast.success('Variant added.')
    } catch (mutationError) {
      setVariantError(getProductErrorMessage(mutationError, 'Could not add this variant.'))
    }
  }

  const handleUpdateVariant = async (input: VariantInput) => {
    if (!editingVariant) return
    setVariantError(null)
    try {
      await updateVariant.mutateAsync({ variantId: editingVariant.id, input })
      setEditingVariant(null)
      toast.success('Variant saved.')
    } catch (mutationError) {
      setVariantError(getProductErrorMessage(mutationError, 'Could not save this variant.'))
    }
  }

  const runDeleteVariant = async () => {
    if (!deletingVariant) return
    setVariantError(null)
    try {
      await deleteVariant.mutateAsync({ variantId: deletingVariant.id })
      setDeletingVariant(null)
      toast.success(`Variant “${deletingVariant.name}” deleted.`)
    } catch (mutationError) {
      setVariantError(getProductErrorMessage(mutationError, 'Could not delete this variant.'))
    }
  }

  return (
    <section aria-labelledby="variants-heading">
      <h2 id="variants-heading" className="text-lg font-semibold">Variants</h2>
      <p className="mt-1 text-sm text-muted">
        Optional variations such as size or colour. A variant price overrides the product price.
      </p>

      {variantError ? <p role="alert" className={`${errorClasses} mt-3`}>{variantError}</p> : null}

      {variantsQuery.isLoading ? (
        <p className="mt-4 text-sm text-muted" role="status">Loading variants…</p>
      ) : variantsQuery.isError ? (
        <p role="alert" className={`${errorClasses} mt-4`}>{getProductErrorMessage(variantsQuery.error, 'Could not load variants.')}</p>
      ) : variants.length === 0 ? (
        <p className="mt-4 rounded-xl bg-canvas px-4 py-4 text-sm text-muted">No variants yet. This product sells as a single item unless you add variants.</p>
      ) : (
        <div className="mt-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm text-muted" role="status">
              {totalCount === 1 ? '1 variant' : `${totalCount} variants`}
            </p>
            {totalPages > 1 ? (
              <p className="text-sm text-muted" role="status">
                Page {page + 1} of {totalPages}
              </p>
            ) : null}
          </div>

          <div className="rounded-2xl border border-line p-4 sm:p-5" aria-label="Product options and pagination">
            <ul className="divide-y divide-line rounded-xl border border-line bg-white">
              {pageVariants.map((variant) =>
                editingVariant?.id === variant.id ? (
                  <li key={variant.id} className="p-4">
                    <VariantForm
                      key={variant.id}
                      initial={variant}
                      productId={product.id}
                      isSaving={updateVariant.isPending}
                      onSubmit={(input) => void handleUpdateVariant(input)}
                      onCancel={() => setEditingVariant(null)}
                    />
                  </li>
                ) : (
                  <li key={variant.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="font-medium text-ink">
                        {variant.name}
                        {!variant.isActive ? (
                          <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Inactive</span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted">
                        {Object.entries(variant.attributes).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                        {variant.sku ? ` · SKU ${variant.sku}` : ''}
                      </p>
                      <p className="text-xs text-muted">
                        {variant.priceMinor !== null ? formatKes(variant.priceMinor) : `Uses product price (${formatKes(product.priceMinor)})`}
                      </p>
                    </div>
                    {!isDeleted ? (
                      <div className="flex shrink-0 gap-2">
                        <button type="button" onClick={() => { setEditingVariant(variant); setVariantError(null) }} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas">
                          Edit
                        </button>
                        <button type="button" onClick={() => setDeletingVariant(variant)} disabled={deleteVariant.isPending} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">
                          Delete
                        </button>
                      </div>
                    ) : null}
                  </li>
                ),
              )}
            </ul>

            {totalPages > 1 ? (
              <CataloguePagination
                page={page}
                totalPages={totalPages}
                isFetching={variantsQuery.isFetching}
                onPrevious={() => setPage((current) => Math.max(0, current - 1))}
                onNext={() => setPage((current) => Math.min(totalPages - 1, current + 1))}
              />
            ) : null}
          </div>
        </div>
      )}

      {!isDeleted ? (
        <div className="mt-5 border-t border-line pt-4">
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
            <Plus size={15} /> Add a variant
          </p>
          <VariantForm
            key="new-variant"
            initial={null}
            productId={product.id}
            isSaving={createVariant.isPending}
            onSubmit={(input) => void handleCreateVariant(input)}
          />
        </div>
      ) : null}

      {deletingVariant ? (
        <ConfirmDialog
          open={deletingVariant !== null}
          title={`Delete “${deletingVariant.name}”?`}
          description="This variant will be removed from the product. Customers will no longer see it as an option."
          confirmLabel={deleteVariant.isPending ? 'Deleting…' : 'Delete variant'}
          variant="danger"
          isPending={deleteVariant.isPending}
          onConfirm={() => void runDeleteVariant()}
          onCancel={() => { if (!deleteVariant.isPending) setDeletingVariant(null) }}
        />
      ) : null}
    </section>
  )
}
