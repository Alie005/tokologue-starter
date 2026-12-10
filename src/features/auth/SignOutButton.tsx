import { useState } from 'react'
import { Button } from '../../components/ui/Button'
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
      <Button variant="secondary" onClick={handleClick} isPending={busy} pendingLabel="Signing out…">
        Sign out
      </Button>
      {error ? <p className={errorClasses}>{error.message}</p> : null}
    </div>
  )
}