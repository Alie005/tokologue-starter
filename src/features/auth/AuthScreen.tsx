import { useState } from 'react'
import { SignInForm } from './SignInForm'
import { SignUpForm } from './SignUpForm'
import { primaryButtonClasses } from './styles'

export function AuthScreen() {
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in')
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null)

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-brand p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-white/15 text-lg font-bold">t</span>
          <span className="text-lg font-semibold tracking-tight">tokologue</span>
        </div>
        <div>
          <h2 className="max-w-xs text-2xl font-semibold leading-tight tracking-tight">
            Your catalogue. Your customers. Your way.
          </h2>
          <p className="mt-3 max-w-sm text-sm leading-6 text-white/75">
            Tokologue gives your business a clear place to show products and manage incoming orders.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          {confirmationEmail ? (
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
          ) : mode === 'sign-in' ? (
            <SignInForm onSwitch={() => setMode('sign-up')} />
          ) : (
            <SignUpForm
              onSwitch={() => setMode('sign-in')}
              onRequiresConfirmation={(email) => setConfirmationEmail(email)}
            />
          )}
        </div>
      </div>
    </div>
  )
}