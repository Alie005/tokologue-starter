import { useState } from 'react'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/feedback/toast-context'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import { slugifyCategoryName } from './catalogue'
import { getProductErrorMessage } from './productErrors'
import {
  useCreateShopCategory,
  useDeleteShopCategory,
  useShopCategories,
  useUpdateShopCategory,
} from './useCategories'
import type { ShopCategory } from './types'

export function CategoryPanel({ shopId }: { shopId: string }) {
  const toast = useToast()
  const categoriesQuery = useShopCategories(shopId)
  const createCategory = useCreateShopCategory()
  const updateCategory = useUpdateShopCategory()
  const deleteCategory = useDeleteShopCategory()
  const [editing, setEditing] = useState<ShopCategory | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [deletingCategory, setDeletingCategory] = useState<ShopCategory | null>(null)
  const [open, setOpen] = useState(true)

  const sortedCategories = [...(categoriesQuery.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))

  const resetForm = () => {
    setEditing(null)
    setName('')
    setError(null)
  }

  const startEdit = (category: ShopCategory) => {
    setEditing(category)
    setName(category.name)
    setError(null)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Enter a category name.')
      return
    }
    const slug = slugifyCategoryName(trimmedName) || 'category'
    try {
      if (editing) {
        await updateCategory.mutateAsync({
          categoryId: editing.id,
          shopId,
          name: trimmedName,
          slug,
          description: editing.description,
          sortOrder: editing.sortOrder,
          isActive: true,
        })
        toast.success(`Category “${trimmedName}” saved.`)
      } else {
        await createCategory.mutateAsync({
          shopId,
          name: trimmedName,
          slug,
          description: null,
          sortOrder: sortedCategories.length,
        })
        toast.success(`Category “${trimmedName}” created.`)
      }
      resetForm()
    } catch (mutationError) {
      setError(getProductErrorMessage(mutationError, 'Could not save this category.'))
    }
  }

  const runDelete = async () => {
    if (!deletingCategory) return
    setError(null)
    try {
      await deleteCategory.mutateAsync({ categoryId: deletingCategory.id })
      toast.success(`Category “${deletingCategory.name}” deleted.`)
      if (editing?.id === deletingCategory.id) resetForm()
      setDeletingCategory(null)
    } catch (mutationError) {
      setDeletingCategory(null)
      setError(
        getProductErrorMessage(
          mutationError,
          'This category is used by products and cannot be deleted.',
        ),
      )
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="shop-categories-heading">
      <h2 className="text-lg font-semibold text-ink">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="shop-categories-panel"
          onClick={() => setOpen((current) => !current)}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          <span id="shop-categories-heading">Shop categories</span>
          <span className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true">▾</span>
        </button>
      </h2>

      <div id="shop-categories-panel" hidden={!open}>
        <p className="mt-1 text-sm text-muted">
          Categories belong to this shop only.
        </p>

        {categoriesQuery.isLoading ? (
          <p className="mt-4 text-sm text-muted" role="status">Loading categories…</p>
        ) : categoriesQuery.isError ? (
          <p role="alert" className={`${errorClasses} mt-4`}>
            {getProductErrorMessage(categoriesQuery.error, 'Could not load categories.')}
          </p>
        ) : sortedCategories.length === 0 ? (
          <p className="mt-4 rounded-xl bg-canvas px-4 py-3 text-sm text-muted">No shop categories yet.</p>
        ) : (
          <ul className="mt-4 flex flex-wrap gap-2">
            {sortedCategories.map((category) => (
              <li
                key={category.id}
                className="inline-flex items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-sm font-medium text-ink"
              >
                <span>{category.name}</span>
                <div className="flex items-center gap-1 border-l border-line pl-2">
                  <button
                    type="button"
                    onClick={() => startEdit(category)}
                    className="text-xs font-semibold text-brand-dark hover:underline"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingCategory(category)}
                    disabled={deleteCategory.isPending}
                    className="text-xs font-semibold text-red-700 hover:underline disabled:opacity-60"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3 border-t border-line pt-5">
          <p className="text-sm font-semibold text-ink">{editing ? 'Edit category' : 'Create category'}</p>
          <div>
            <label className={labelClasses} htmlFor="category-name">Category name</label>
            <input
              id="category-name"
              className={inputClasses}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Home goods"
              maxLength={80}
              required
            />
          </div>
          {error ? <p role="alert" className={errorClasses}>{error}</p> : null}
          <div className="flex gap-2">
            <button type="submit" disabled={createCategory.isPending || updateCategory.isPending} className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
              {editing ? 'Save category' : 'Create category'}
            </button>
            {editing ? (
              <button type="button" onClick={resetForm} className="rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas">
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
      </div>

      {deletingCategory ? (
        <ConfirmDialog
          open={deletingCategory !== null}
          title={`Delete “${deletingCategory.name}”?`}
          description="This category will be removed from this shop."
          confirmLabel={deleteCategory.isPending ? 'Deleting…' : 'Delete category'}
          variant="danger"
          isPending={deleteCategory.isPending}
          onConfirm={() => void runDelete()}
          onCancel={() => { if (!deleteCategory.isPending) setDeletingCategory(null) }}
        />
      ) : null}
    </section>
  )
}
