interface CataloguePaginationProps {
  page: number
  totalPages: number
  isFetching?: boolean
  showPageIndicator?: boolean
  onPrevious: () => void
  onNext: () => void
}

export function CataloguePagination({
  page,
  totalPages,
  isFetching,
  showPageIndicator = false,
  onPrevious,
  onNext,
}: CataloguePaginationProps) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
      {showPageIndicator ? (
        <p className="text-sm text-muted">Page {page + 1} of {totalPages}</p>
      ) : <div />}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={page <= 0 || isFetching}
          onClick={onPrevious}
          className="min-h-11 rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Previous
        </button>
        <button
          type="button"
          disabled={page >= totalPages - 1 || isFetching}
          onClick={onNext}
          className="min-h-11 rounded-xl border border-line px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Next
        </button>
      </div>
    </div>
  )
}
