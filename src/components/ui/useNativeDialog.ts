import { useEffect, useRef } from 'react'

/**
 * Drives a native <dialog>: opens with showModal(), closes on Esc (via the
 * dialog's cancel event) or when `open` becomes false, and returns focus to
 * the element that was focused before opening.
 */
export function useNativeDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return undefined
    if (open && !dialog.open) {
      returnFocusRef.current = document.activeElement as HTMLElement | null
      dialog.showModal()
      const focusTarget = dialog.querySelector<HTMLElement>('[data-autofocus]') ?? dialog
      focusTarget.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
    return undefined
  }, [open])

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return undefined
    const handleCancel = (event: Event) => {
      if (dialog.dataset.busy === 'true') {
        event.preventDefault()
        return
      }
      onCloseRef.current()
    }
    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [])

  useEffect(() => {
    const dialog = ref.current
    return () => {
      if (dialog?.open) dialog.close()
      returnFocusRef.current?.focus?.()
    }
  }, [])

  const handleBackdropClick = (event: React.MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget && dialogNotBusy(event.currentTarget)) {
      onCloseRef.current()
    }
  }

  return { ref, handleBackdropClick }
}

function dialogNotBusy(dialog: HTMLDialogElement): boolean {
  return dialog.dataset.busy !== 'true'
}
