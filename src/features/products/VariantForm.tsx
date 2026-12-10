import { useState } from 'react'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import { formatVariantAttributes, parseVariantAttributes } from './catalogue'
import { kesInputValue, parseKesToMinor } from './money'
import type { VariantInput } from './useProducts'
import type { ProductVariantRecord } from './types'

interface VariantFormProps {
  initial: ProductVariantRecord | null
  productId: string
  isSaving: boolean
  onSubmit: (input: VariantInput) => void
  onCancel?: () => void
}

export function VariantForm({ initial, productId, isSaving, onSubmit, onCancel }: VariantFormProps) {
  const [name, setName] = useState(initial?.name ?? '')
  const [sku, setSku] = useState(initial?.sku ?? '')
  const [attributesText, setAttributesText] = useState(
    initial ? formatVariantAttributes(initial.attributes) : '',
  )
  const [price, setPrice] = useState(kesInputValue(initial?.priceMinor))
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0))
  const [isActive, setIsActive] = useState(initial?.isActive ?? true)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (!name.trim()) {
      setError('Enter a variant name.')
      return
    }
    let attributes: Record<string, string>
    try {
      attributes = parseVariantAttributes(attributesText)
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : 'Check the variant attributes.')
      return
    }
    let priceMinor: number | null = null
    if (price.trim()) {
      try {
        priceMinor = parseKesToMinor(price)
      } catch (parseError) {
        setError(parseError instanceof Error ? parseError.message : 'Enter a valid KES price.')
        return
      }
    }
    const parsedSort = Number.parseInt(sortOrder, 10)
    if (!Number.isInteger(parsedSort) || parsedSort < 0) {
      setError('Sort order must be a whole number of 0 or more.')
      return
    }
    onSubmit({
      productId,
      name: name.trim(),
      sku: sku.trim() ? sku.trim() : null,
      attributes,
      priceMinor,
      sortOrder: parsedSort,
      isActive,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-line bg-canvas p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClasses} htmlFor={`variant-name-${initial?.id ?? 'new'}`}>Variant name</label>
          <input id={`variant-name-${initial?.id ?? 'new'}`} className={inputClasses} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Large / Red" maxLength={120} required />
        </div>
        <div>
          <label className={labelClasses} htmlFor={`variant-sku-${initial?.id ?? 'new'}`}>SKU (optional)</label>
          <input id={`variant-sku-${initial?.id ?? 'new'}`} className={inputClasses} value={sku} onChange={(event) => setSku(event.target.value)} maxLength={64} />
        </div>
      </div>
      <div>
        <label className={labelClasses} htmlFor={`variant-attrs-${initial?.id ?? 'new'}`}>Attributes (one per line)</label>
        <textarea
          id={`variant-attrs-${initial?.id ?? 'new'}`}
          className={`${inputClasses} min-h-20`}
          value={attributesText}
          onChange={(event) => setAttributesText(event.target.value)}
          placeholder={'Size: Large\nColour: Red'}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className={labelClasses} htmlFor={`variant-price-${initial?.id ?? 'new'}`}>Price override KES (optional)</label>
          <input id={`variant-price-${initial?.id ?? 'new'}`} className={inputClasses} value={price} onChange={(event) => setPrice(event.target.value)} placeholder="Uses product price" inputMode="decimal" />
        </div>
        <div>
          <label className={labelClasses} htmlFor={`variant-sort-${initial?.id ?? 'new'}`}>Sort order</label>
          <input id={`variant-sort-${initial?.id ?? 'new'}`} className={inputClasses} value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} inputMode="numeric" />
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm font-medium text-ink">
          <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
          Active
        </label>
      </div>
      {error ? <p role="alert" className={errorClasses}>{error}</p> : null}
      <div className="flex gap-2">
        <button type="submit" disabled={isSaving} className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
          {isSaving ? 'Saving…' : initial ? 'Save variant' : 'Add variant'}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel} disabled={isSaving} className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-60">
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  )
}
