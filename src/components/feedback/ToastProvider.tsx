import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { X } from 'lucide-react'
import { ToastContext, type ToastApi, type ToastOptions, type ToastTone } from './toast-context'

export type { ToastApi, ToastOptions, ToastTone } from './toast-context'

interface ToastItemData {
  id: number
  tone: ToastTone
  message: string
  retryLabel?: string
  onRetry?: () => void
  nonce: number
}

const DURATIONS: Record<ToastTone, number> = {
  success: 4000,
  info: 5000,
  error: 8000,
}

const MAX_VISIBLE = 3
const LEAVE_MS = 200

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItemData[]>([])
  const nextIdRef = useRef(1)

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  const push = useCallback((tone: ToastTone, message: string, options?: ToastOptions) => {
    setToasts((current) => {
      const existing = current.find((toast) => toast.tone === tone && toast.message === message)
      if (existing) {
        return current.map((toast) =>
          toast.id === existing.id ? { ...toast, nonce: toast.nonce + 1, onRetry: options?.onRetry ?? toast.onRetry } : toast,
        )
      }
      const item: ToastItemData = {
        id: nextIdRef.current,
        tone,
        message,
        retryLabel: options?.retryLabel,
        onRetry: options?.onRetry,
        nonce: 0,
      }
      nextIdRef.current += 1
      return [...current, item].slice(-MAX_VISIBLE)
    })
  }, [])

  const api: ToastApi = {
    success: useCallback((message: string) => push('success', message), [push]),
    info: useCallback((message: string) => push('info', message), [push]),
    error: useCallback(
      (message: string, options?: ToastOptions) => push('error', message, options),
      [push],
    ),
    dismiss,
  }

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-[max(1rem,env(safe-area-inset-top))] z-50 flex flex-col items-center gap-2 px-4 lg:inset-x-auto lg:right-4 lg:top-auto lg:bottom-4 lg:items-end lg:px-0">
        {toasts.map((toast) => (
          <ToastView key={toast.id} toast={toast} nonce={toast.nonce} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

function ToastView({
  toast,
  nonce,
  onDismiss,
}: {
  toast: ToastItemData
  nonce: number
  onDismiss: (id: number) => void
}) {
  const [leaving, setLeaving] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const remainingRef = useRef(DURATIONS[toast.tone])
  const startedRef = useRef(0)

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  const beginLeave = useCallback(() => {
    setLeaving(true)
    leaveTimerRef.current = setTimeout(() => onDismiss(toast.id), LEAVE_MS)
  }, [onDismiss, toast.id])

  const startTimer = useCallback(
    (ms: number) => {
      clearTimer()
      startedRef.current = Date.now()
      timerRef.current = setTimeout(beginLeave, ms)
    },
    [beginLeave],
  )

  useEffect(() => {
    remainingRef.current = DURATIONS[toast.tone]
    startTimer(remainingRef.current)
    return () => {
      clearTimer()
      if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current)
    }
  }, [nonce, startTimer, toast.tone])

  const pause = () => {
    if (timerRef.current) {
      clearTimer()
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedRef.current))
    }
  }

  const resume = () => {
    if (!leaving) startTimer(remainingRef.current)
  }

  const toneClasses =
    toast.tone === 'error'
      ? 'border-red-200 bg-red-50 text-red-800'
      : toast.tone === 'success'
        ? 'border-brand/30 bg-brand-soft text-brand-dark'
        : 'border-line bg-white text-ink'

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocus={pause}
      onBlur={resume}
      onTouchStart={pause}
      onTouchEnd={resume}
      className={`pointer-events-auto flex w-full max-w-sm items-start gap-2 rounded-2xl border px-4 py-3 shadow-soft transition-opacity duration-200 motion-reduce:animate-none ${leaving ? 'opacity-0' : 'animate-toast-in opacity-100'} ${toneClasses}`}
    >
      <p className="min-w-0 flex-1 text-sm leading-6">{toast.message}</p>
      {toast.onRetry ? (
        <button
          type="button"
          onClick={() => {
            toast.onRetry?.()
            onDismiss(toast.id)
          }}
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-2 text-sm font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          {toast.retryLabel ?? 'Retry'}
        </button>
      ) : null}
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(toast.id)}
        className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  )
}
