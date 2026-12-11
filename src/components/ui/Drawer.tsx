import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { useNativeDialog } from './useNativeDialog'

interface DrawerProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  isBusy?: boolean
}

export function Drawer({ open, title, onClose, children, isBusy = false }: DrawerProps) {
  const { ref, handleBackdropClick } = useNativeDialog(open, onClose)

  return (
    <dialog
      ref={ref}
      data-busy={isBusy ? 'true' : undefined}
      aria-label={title}
      onClick={handleBackdropClick}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-full border-l border-line bg-white p-0 text-ink shadow-soft backdrop:bg-black/40 sm:max-w-md"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h2 className="min-w-0 truncate text-lg font-semibold tracking-tight">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Close"
            autoFocus
            className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </dialog>
  )
}
