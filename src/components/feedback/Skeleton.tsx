interface SkeletonProps {
  className?: string
}

export function Skeleton({ className = '' }: SkeletonProps) {
  return <div aria-hidden="true" className={`animate-tk-pulse rounded-lg bg-line ${className}`} />
}

export function SkeletonCard() {
  return (
    <div aria-hidden="true" className="overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
      <div className="aspect-[4/3] animate-tk-pulse bg-line" />
      <div className="space-y-2 p-4">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-3 w-1/3" />
      </div>
    </div>
  )
}

export function SkeletonRow() {
  return (
    <div aria-hidden="true" className="flex items-center gap-3 rounded-2xl border border-line bg-white p-4 shadow-soft">
      <Skeleton className="h-12 w-12 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1 space-y-2">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3 w-1/3" />
      </div>
    </div>
  )
}
