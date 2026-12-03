import { useState, type FormEvent } from 'react'
import { useCreateSellerAccount } from './useSellerAccounts'
import { errorClasses, inputClasses, labelClasses, primaryButtonClasses } from '../auth/styles'

export function SellerAccountOnboarding() {
  const create = useCreateSellerAccount()
  const [name, setName] = useState('')
  const [error, setError] = useState<Error | null>(null)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)

    const trimmed = name.trim()
    if (!trimmed) {
      setError(new Error('Enter a name for your seller account.'))
      return
    }

    create.mutate(trimmed, {
      onError: (cause) => {
        const code = (cause as { code?: string }).code
        if (code === '23505') {
          setError(new Error('You already have a seller account.'))
          return
        }
        setError(cause instanceof Error ? cause : new Error('Could not create your seller account.'))
      },
    })
  }

  return (
    <div className="mx-auto max-w-md py-10">
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-brand">Seller workspace</p>
      <h1 className="text-2xl font-semibold tracking-tight">Create your seller account</h1>
      <p className="mt-2 text-sm leading-6 text-muted">
        We couldn&apos;t find your seller account. Create it to continue.
      </p>

      <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
        <div>
          <label className={labelClasses} htmlFor="seller-account-name">
            Business name
          </label>
          <input
            id="seller-account-name"
            className={inputClasses}
            type="text"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>

        {error ? <p className={errorClasses}>{error.message}</p> : null}

        <button className={primaryButtonClasses} type="submit" disabled={create.isPending}>
          {create.isPending ? 'Creating…' : 'Create seller account'}
        </button>
      </form>
    </div>
  )
}