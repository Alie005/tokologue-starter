import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'

export interface BreadcrumbItem {
  label: string
  href?: string
}

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  if (items.length === 0) return null
  const current = items[items.length - 1]
  const parent = items.length > 1 ? items[items.length - 2] : null

  return (
    <nav aria-label="Breadcrumb" className="mb-3">
      {parent?.href ? (
        <Link
          to={parent.href}
          className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-dark hover:underline sm:hidden"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          {parent.label}
        </Link>
      ) : null}
      <ol className="hidden flex-wrap items-center gap-1 text-sm sm:flex">
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          return (
            <li key={`${item.label}-${index}`} className="flex items-center gap-1">
              {index > 0 ? <ChevronRight size={14} aria-hidden="true" className="text-muted" /> : null}
              {item.href && !isLast ? (
                <Link to={item.href} className="font-medium text-brand-dark hover:underline">
                  {item.label}
                </Link>
              ) : (
                <span aria-current={isLast ? 'page' : undefined} className={isLast ? 'font-semibold text-ink' : 'text-muted'}>
                  {item.label}
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {!(parent?.href) ? (
        <span className="text-sm font-semibold text-ink sm:hidden" aria-current="page">
          {current.label}
        </span>
      ) : null}
    </nav>
  )
}
