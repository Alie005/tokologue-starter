import type { CatalogueSort, ProductStatus } from './types'

export const productStatusLabels: Record<ProductStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  hidden: 'Hidden',
  archived: 'Archived',
  deleted: 'Deleted',
}

export const productStatusClasses: Record<ProductStatus, string> = {
  draft: 'bg-amber-50 text-amber-800',
  published: 'bg-emerald-50 text-emerald-800',
  hidden: 'bg-slate-100 text-slate-700',
  archived: 'bg-orange-50 text-orange-800',
  deleted: 'bg-red-50 text-red-700',
}

export const catalogueSortOptions: { value: CatalogueSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'name', label: 'Name A-Z' },
  { value: 'price_asc', label: 'Price low to high' },
  { value: 'price_desc', label: 'Price high to low' },
  { value: 'published', label: 'Recently published' },
]

export function slugifyCategoryName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * Parse variant attributes entered one per line as "Key: Value" (or
 * "Key = Value") into a validated string map.
 */
export function parseVariantAttributes(text: string): Record<string, string> {
  const attributes: Record<string, string> = {}
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  if (lines.length === 0) {
    throw new Error('Add at least one variant attribute, such as "Size: Large".')
  }
  if (lines.length > 10) {
    throw new Error('A variant can have at most 10 attributes.')
  }
  for (const line of lines) {
    const separatorIndex = line.search(/[:=]/)
    if (separatorIndex < 0) {
      throw new Error(`Attribute "${line}" needs a colon, for example "Size: Large".`)
    }
    const key = line.slice(0, separatorIndex).trim()
    const value = line.slice(separatorIndex + 1).trim()
    if (!key || key.length > 50) {
      throw new Error('Attribute names must be 1-50 characters.')
    }
    if (!value || value.length > 100) {
      throw new Error(`Attribute "${key}" needs a value of 1-100 characters.`)
    }
    if (Object.prototype.hasOwnProperty.call(attributes, key)) {
      throw new Error(`Attribute "${key}" is listed more than once.`)
    }
    attributes[key] = value
  }
  return attributes
}

export function formatVariantAttributes(attributes: Record<string, string>): string {
  return Object.entries(attributes)
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n')
}
