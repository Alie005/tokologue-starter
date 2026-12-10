import { createContext, useContext } from 'react'

export type ToastTone = 'success' | 'info' | 'error'

export interface ToastOptions {
  retryLabel?: string
  onRetry?: () => void
}

export interface ToastApi {
  success: (message: string) => void
  info: (message: string) => void
  error: (message: string, options?: ToastOptions) => void
  dismiss: (id: number) => void
}

export const ToastContext = createContext<ToastApi | null>(null)

export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used within ToastProvider')
  return api
}
