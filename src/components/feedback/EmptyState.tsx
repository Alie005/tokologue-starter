import type { ReactNode } from 'react'

interface EmptyStateProps {
  title: string
  description?: string
  action?: ReactNode
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-white px-5 py-10 text-center shadow-soft">
      <p className="font-semibold text-ink">{title}</p>
      {description ? <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-muted">{description}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  )
}
