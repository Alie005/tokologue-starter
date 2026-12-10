import { Search } from 'lucide-react'
import { inputClasses } from '../auth/styles'
import { catalogueSortOptions } from './catalogue'
import type { CatalogueSort, PlatformCategory, ProductStatus, ShopCategory } from './types'

interface CatalogueFiltersProps {
  searchInput: string
  onSearchInputChange: (value: string) => void
  statusFilter: ProductStatus | 'all'
  onStatusFilterChange: (value: ProductStatus | 'all') => void
  platformCategoryId: string | null
  onPlatformCategoryChange: (value: string | null) => void
  shopCategoryId: string | null
  onShopCategoryChange: (value: string | null) => void
  sort: CatalogueSort
  onSortChange: (value: CatalogueSort) => void
  platformCategories: PlatformCategory[]
  shopCategories: ShopCategory[]
}

export function CatalogueFilters({
  searchInput,
  onSearchInputChange,
  statusFilter,
  onStatusFilterChange,
  platformCategoryId,
  onPlatformCategoryChange,
  shopCategoryId,
  onShopCategoryChange,
  sort,
  onSortChange,
  platformCategories,
  shopCategories,
}: CatalogueFiltersProps) {
  return (
    <div className="mt-4 grid gap-3 md:grid-cols-[1.4fr_repeat(4,1fr)]">
      <div className="relative">
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <label className="sr-only" htmlFor="catalogue-search">Search products</label>
        <input
          id="catalogue-search"
          type="search"
          className={`${inputClasses} pl-9`}
          placeholder="Search title, description, category, variant"
          value={searchInput}
          onChange={(event) => onSearchInputChange(event.target.value)}
        />
      </div>
      <div>
        <label className="sr-only" htmlFor="catalogue-status">Status</label>
        <select
          id="catalogue-status"
          className={inputClasses}
          value={statusFilter}
          onChange={(event) => onStatusFilterChange(event.target.value as ProductStatus | 'all')}
        >
          <option value="all">All statuses</option>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="hidden">Hidden</option>
          <option value="archived">Archived</option>
        </select>
      </div>
      <div>
        <label className="sr-only" htmlFor="catalogue-platform-category">Platform category</label>
        <select
          id="catalogue-platform-category"
          className={inputClasses}
          value={platformCategoryId ?? ''}
          onChange={(event) => onPlatformCategoryChange(event.target.value || null)}
        >
          <option value="">Platform: all</option>
          {platformCategories.map((category) => (
            <option key={category.id} value={category.id}>{category.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="sr-only" htmlFor="catalogue-shop-category">Shop category</label>
        <select
          id="catalogue-shop-category"
          className={inputClasses}
          value={shopCategoryId ?? ''}
          onChange={(event) => onShopCategoryChange(event.target.value || null)}
        >
          <option value="">Shop: all</option>
          {shopCategories.map((category) => (
            <option key={category.id} value={category.id}>{category.name}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="sr-only" htmlFor="catalogue-sort">Sort</label>
        <select
          id="catalogue-sort"
          className={inputClasses}
          value={sort}
          onChange={(event) => onSortChange(event.target.value as CatalogueSort)}
        >
          {catalogueSortOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </div>
    </div>
  )
}
