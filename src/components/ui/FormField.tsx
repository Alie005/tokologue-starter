import type { ReactNode } from 'react'
import { labelClasses } from '../../features/auth/styles'

interface FormFieldProps {
  id: string
  label: string
  hint?: string
  error?: string | null
  optional?: boolean
  children: ReactNode
}

export function FormField({ id, label, hint, error, optional = false, children }: FormFieldProps) {
  return (
    <div>
      <label className={labelClasses} htmlFor={id}>
        {label}
        {optional ? <span className="text-muted"> (optional)</span> : null}
      </label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="mt-1 text-xs leading-5 text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs leading-5 text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  )
}
