import { useEffect, useState } from 'react'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import { kesInputValue, parseKesToMinor } from './money'
import type { PlatformCategory, ProductRecord, ShopCategory } from './types'

export interface ProductFormValues {
  title: string
  description: string | null
  priceMinor: number
  platformCategoryId: string | null
  shopCategoryId: string | null
}

interface ProductFormProps {
  platformCategories: PlatformCategory[]
  shopCategories: ShopCategory[]
  initial?: ProductRecord | null
  submitLabel: string
  isSaving: boolean
  error: string | null
  onSubmit: (values: ProductFormValues) => void
  onCancel?: () => void
  onDirtyChange?: (dirty: boolean) => void
}

export function ProductForm({
  platformCategories,
  shopCategories,
  initial,
  submitLabel,
  isSaving,
  error,
  onSubmit,
  onCancel,
  onDirtyChange,
}: ProductFormProps) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [price, setPrice] = useState(kesInputValue(initial?.priceMinor))
  const [platformCategoryId, setPlatformCategoryId] = useState(initial?.platformCategoryId ?? '')
  const [shopCategoryId, setShopCategoryId] = useState(initial?.shopCategoryId ?? '')
  const [localError, setLocalError] = useState<string | null>(null)

  const isDirty =
    title !== (initial?.title ?? '') ||
    description !== (initial?.description ?? '') ||
    price !== kesInputValue(initial?.priceMinor) ||
    platformCategoryId !== (initial?.platformCategoryId ?? '') ||
    shopCategoryId !== (initial?.shopCategoryId ?? '')

  useEffect(() => {
    onDirtyChange?.(isDirty)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDirty])

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    setLocalError(null)
    if (!title.trim()) {
      setLocalError('Enter a product title.')
      return
    }
    let priceMinor: number
    try {
      priceMinor = parseKesToMinor(price)
    } catch (parseError) {
      setLocalError(parseError instanceof Error ? parseError.message : 'Enter a valid KES price.')
      return
    }
    onSubmit({
      title: title.trim(),
      description: description.trim() ? description.trim() : null,
      priceMinor,
      platformCategoryId: platformCategoryId || null,
      shopCategoryId: shopCategoryId || null,
    })
  }

  const shownError = localError ?? error

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className={labelClasses} htmlFor="product-title">
          Product title
        </label>
        <input
          id="product-title"
          className={inputClasses}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="e.g. Handmade sisal basket"
          maxLength={200}
          required
        />
      </div>

      <div>
        <label className={labelClasses} htmlFor="product-description">
          Description (optional)
        </label>
        <textarea
          id="product-description"
          className={`${inputClasses} min-h-24`}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Tell customers what this product is, its size, materials, and condition."
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className={labelClasses} htmlFor="product-price">
            Price (KES)
          </label>
          <input
            id="product-price"
            className={inputClasses}
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            placeholder="1250.00"
            inputMode="decimal"
            required
          />
        </div>
        <div>
          <label className={labelClasses} htmlFor="product-platform-category">
            Platform category (optional)
          </label>
          <select
            id="product-platform-category"
            className={inputClasses}
            value={platformCategoryId}
            onChange={(event) => setPlatformCategoryId(event.target.value)}
          >
            <option value="">None</option>
            {platformCategories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClasses} htmlFor="product-shop-category">
            Shop category (optional)
          </label>
          <select
            id="product-shop-category"
            className={inputClasses}
            value={shopCategoryId}
            onChange={(event) => setShopCategoryId(event.target.value)}
          >
            <option value="">None</option>
            {shopCategories
              .filter((category) => category.isActive || category.id === initial?.shopCategoryId)
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
          </select>
        </div>
      </div>

      {shownError ? (
        <p role="alert" className={errorClasses}>
          {shownError}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={isSaving}
          className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSaving ? 'Saving…' : submitLabel}
        </button>
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-canvas disabled:opacity-60"
          >
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  )
}
