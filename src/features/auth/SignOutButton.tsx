import { useState } from 'react'
import { useAuth } from './auth-context'
import { errorClasses } from './styles'

export function SignOutButton() {
  const { status, signOut } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error | null>(null)

  if (status !== 'signed-in') {
    return null
  }

  const handleClick = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await signOut()
      if (result.error) {
        setError(result.error)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught : new Error('Failed to sign out.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-end">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        className="rounded-xl border border-line px-3 py-2 text-sm font-medium text-muted transition hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? 'Signing out…' : 'Sign out'}
      </button>
      {error ? <p className={errorClasses}>{error.message}</p> : null}
    </div>
  )
}