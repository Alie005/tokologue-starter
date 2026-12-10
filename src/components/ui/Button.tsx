import type { ButtonHTMLAttributes, ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'danger'

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  variant?: ButtonVariant
  type?: 'button' | 'submit' | 'reset'
  isPending?: boolean
  pendingLabel?: string
  disabledReason?: string
  children: ReactNode
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-dark',
  secondary: 'border border-line bg-white text-ink hover:bg-canvas',
  tertiary: 'text-brand-dark hover:bg-brand-soft',
  danger: 'bg-red-700 text-white hover:bg-red-800',
}

export function Button({
  variant = 'primary',
  type = 'button',
  isPending = false,
  pendingLabel,
  disabledReason,
  disabled,
  onClick,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || isPending

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        {...rest}
        type={type}
        disabled={isDisabled}
        aria-busy={isPending || undefined}
        onClick={(event) => {
          if (isPending) return
          onClick?.(event)
        }}
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-base font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:active:scale-100 sm:min-h-10 sm:text-sm ${variantClasses[variant]} ${className}`}
      >
        {isPending ? (
          <span
            aria-hidden="true"
            className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
        ) : null}
        {isPending && pendingLabel ? pendingLabel : children}
      </button>
      {disabled && !isPending && disabledReason ? (
        <span className="text-xs leading-5 text-muted">{disabledReason}</span>
      ) : null}
    </span>
  )
}
