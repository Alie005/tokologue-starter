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
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [description, setDescription] = useState('')
  const [sortOrder, setSortOrder] = useState('0')
  const [error, setError] = useState<string | null>(null)
  const [deletingCategory, setDeletingCategory] = useState<ShopCategory | null>(null)
  const [open, setOpen] = useState(true)

  const resetForm = () => {
    setEditing(null)
    setName('')
    setSlug('')
    setSlugEdited(false)
    setDescription('')
    setSortOrder('0')
  }

  const startEdit = (category: ShopCategory) => {
    setEditing(category)
    setName(category.name)
    setSlug(category.slug)
    setSlugEdited(true)
    setDescription(category.description ?? '')
    setSortOrder(String(category.sortOrder))
    setError(null)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    const parsedSort = Number.parseInt(sortOrder, 10)
    if (!name.trim()) {
      setError('Enter a category name.')
      return
    }
    if (!slug.trim() || slugifyCategoryName(slug) !== slug.trim()) {
      setError('Use a URL slug with lowercase letters, numbers, and hyphens, such as "home-goods".')
      return
    }
    if (!Number.isInteger(parsedSort) || parsedSort < 0) {
      setError('Sort order must be a whole number of 0 or more.')
      return
    }
    try {
      if (editing) {
        await updateCategory.mutateAsync({
          categoryId: editing.id,
          shopId,
          name,
          slug,
          description: description.trim() ? description : null,
          sortOrder: parsedSort,
          isActive: editing.isActive,
        })
        toast.success(`Category “${name.trim()}” saved.`)
      } else {
        await createCategory.mutateAsync({
          shopId,
          name,
          slug,
          description: description.trim() ? description : null,
          sortOrder: parsedSort,
        })
        toast.success(`Category “${name.trim()}” created.`)
      }
      resetForm()
    } catch (mutationError) {
      setError(getProductErrorMessage(mutationError, 'Could not save this category.'))
    }
  }

  const toggleActive = async (category: ShopCategory) => {
    setError(null)
    try {
      await updateCategory.mutateAsync({
        categoryId: category.id,
        shopId,
        name: category.name,
        slug: category.slug,
        description: category.description,
        sortOrder: category.sortOrder,
        isActive: !category.isActive,
      })
      toast.success(`Category “${category.name}” ${!category.isActive ? 'activated' : 'deactivated'}.`)
    } catch (mutationError) {
      toast.error(getProductErrorMessage(mutationError, 'Could not update this category.'))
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
          'This category is used by products and cannot be deleted. Deactivate it instead.',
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
          Categories belong to this shop only. Products keep working if a category is deactivated.
        </p>

      {categoriesQuery.isLoading ? (
        <p className="mt-4 text-sm text-muted" role="status">Loading categories…</p>
      ) : categoriesQuery.isError ? (
        <p role="alert" className={`${errorClasses} mt-4`}>
          {getProductErrorMessage(categoriesQuery.error, 'Could not load categories.')}
        </p>
      ) : (categoriesQuery.data ?? []).length === 0 ? (
        <p className="mt-4 rounded-xl bg-canvas px-4 py-3 text-sm text-muted">No shop categories yet.</p>
      ) : (
        <ul className="mt-4 max-h-96 divide-y divide-line overflow-y-auto rounded-xl border border-line [scrollbar-gutter:stable]">
          {(categoriesQuery.data ?? []).map((category) => (
            <li key={category.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium text-ink">
                  {category.name}
                  {!category.isActive ? (
                    <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                      Inactive
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-muted">/{category.slug}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => startEdit(category)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas">
                  Edit
                </button>
                <button type="button" onClick={() => void toggleActive(category)} disabled={updateCategory.isPending} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas disabled:opacity-60">
                  {category.isActive ? 'Deactivate' : 'Activate'}
                </button>
                <button type="button" onClick={() => setDeletingCategory(category)} disabled={deleteCategory.isPending} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-3 border-t border-line pt-5">
        <p className="text-sm font-semibold text-ink">{editing ? 'Edit category' : 'Create category'}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClasses} htmlFor="category-name">Name</label>
            <input
              id="category-name"
              className={inputClasses}
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                if (!slugEdited) setSlug(slugifyCategoryName(event.target.value))
              }}
              placeholder="e.g. Home goods"
              maxLength={80}
              required
            />
          </div>
          <div>
            <label className={labelClasses} htmlFor="category-slug">URL slug</label>
            <input
              id="category-slug"
              className={inputClasses}
              value={slug}
              onChange={(event) => {
                setSlugEdited(true)
                setSlug(event.target.value)
              }}
              placeholder="home-goods"
              required
            />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
          <div>
            <label className={labelClasses} htmlFor="category-description">Description (optional)</label>
            <input
              id="category-description"
              className={inputClasses}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div>
            <label className={labelClasses} htmlFor="category-sort">Sort order</label>
            <input
              id="category-sort"
              className={inputClasses}
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value)}
              inputMode="numeric"
            />
          </div>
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
          description="This category will be removed from this shop. Products using it must be moved or the category deactivated instead."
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
