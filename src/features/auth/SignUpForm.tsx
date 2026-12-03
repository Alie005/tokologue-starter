import { useState, type FormEvent } from 'react'
import { useAuth } from './auth-context'
import { errorClasses, inputClasses, labelClasses, primaryButtonClasses } from './styles'

interface SignUpFormProps {
  onSwitch: () => void
  onRequiresConfirmation: (email: string) => void
}

export function SignUpForm({ onSwitch, onRequiresConfirmation }: SignUpFormProps) {
  const { signUp } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<Error | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)

    if (password.length < 8) {
      setError(new Error('Password must be at least 8 characters.'))
      return
    }
    if (password !== confirm) {
      setError(new Error('Passwords do not match.'))
      return
    }

    setSubmitting(true)
    try {
      const result = await signUp(email.trim(), password)
      if (result.error) {
        setError(result.error)
        return
      }
      if (result.requiresEmailConfirmation) {
        onRequiresConfirmation(email.trim())
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught : new Error('Something went wrong. Please try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-brand">Seller workspace</p>
      <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
      <p className="mt-2 text-sm text-muted">Start selling with Tokologue.</p>

      <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
        <div>
          <label className={labelClasses} htmlFor="signup-email">
            Email
          </label>
          <input
            id="signup-email"
            className={inputClasses}
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>

        <div>
          <label className={labelClasses} htmlFor="signup-password">
            Password
          </label>
          <input
            id="signup-password"
            className={inputClasses}
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        <div>
          <label className={labelClasses} htmlFor="signup-confirm">
            Confirm password
          </label>
          <input
            id="signup-confirm"
            className={inputClasses}
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </div>

        {error ? <p className={errorClasses}>{error.message}</p> : null}

        <button className={primaryButtonClasses} type="submit" disabled={submitting}>
          {submitting ? 'Creating account…' : 'Create account'}
        </button>
      </form>

      <p className="mt-5 text-xs text-muted">
        Already have an account?{' '}
        <button className="font-semibold text-brand-dark hover:underline" type="button" onClick={onSwitch}>
          Sign in
        </button>
      </p>
    </div>
  )
}