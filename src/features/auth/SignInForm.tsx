import { useState, type FormEvent } from 'react'
import { useAuth } from './auth-context'
import { errorClasses, inputClasses, labelClasses, primaryButtonClasses } from './styles'

export function SignInForm({ onSwitch }: { onSwitch: () => void }) {
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<Error | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const result = await signIn(email.trim(), password)
      if (result.error) {
        setError(result.error)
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
      <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
      <p className="mt-2 text-sm text-muted">Access your seller workspace.</p>

      <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
        <div>
          <label className={labelClasses} htmlFor="signin-email">
            Email
          </label>
          <input
            id="signin-email"
            className={inputClasses}
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>

        <div>
          <label className={labelClasses} htmlFor="signin-password">
            Password
          </label>
          <input
            id="signin-password"
            className={inputClasses}
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        {error ? <p className={errorClasses}>{error.message}</p> : null}

        <button className={primaryButtonClasses} type="submit" disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      <p className="mt-5 text-xs text-muted">
        New seller?{' '}
        <button className="font-semibold text-brand-dark hover:underline" type="button" onClick={onSwitch}>
          Create an account
        </button>
      </p>
    </div>
  )
}