import { useState } from 'react'
import { SignInForm } from './SignInForm'
import { SignUpForm } from './SignUpForm'
import { primaryButtonClasses } from './styles'

export function AuthScreen() {
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in')
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null)

  if (confirmationEmail) {
    return (
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-brand">Check your inbox</p>
        <h1 className="text-2xl font-semibold tracking-tight">Confirm your email</h1>
        <p className="mt-3 text-sm leading-6 text-muted">
          We sent a confirmation link to <span className="font-medium text-ink">{confirmationEmail}</span>. Follow
          it to activate your seller account, then sign in.
        </p>
        <button
          className={`${primaryButtonClasses} mt-6`}
          type="button"
          onClick={() => {
            setConfirmationEmail(null)
            setMode('sign-in')
          }}
        >
          Back to sign in
        </button>
      </div>
    )
  }

  return mode === 'sign-in' ? (
    <SignInForm onSwitch={() => setMode('sign-up')} />
  ) : (
    <SignUpForm
      onSwitch={() => setMode('sign-in')}
      onRequiresConfirmation={(email) => setConfirmationEmail(email)}
    />
  )
}
