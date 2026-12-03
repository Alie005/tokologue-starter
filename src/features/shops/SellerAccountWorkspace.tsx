import type { ReactNode } from 'react'
import { useSellerAccounts } from './useSellerAccounts'
import { SellerAccountOnboarding } from './SellerAccountOnboarding'
import { AuthenticatedShell } from './AuthenticatedShell'
import { LoadingScreen } from '../auth/AuthStatus'

export function SellerAccountWorkspace({ children }: { children: ReactNode }) {
  const { data, isLoading, isError, error, refetch, isFetching } = useSellerAccounts()

  if (isLoading) {
    return (
      <AuthenticatedShell>
        <LoadingScreen />
      </AuthenticatedShell>
    )
  }

  if (isError) {
    return (
      <AuthenticatedShell>
        <div className="mx-auto max-w-md py-10 text-center">
          <p className="text-sm text-red-700">
            {error instanceof Error ? error.message : 'Could not load your seller account.'}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="mt-4 rounded-xl border border-line px-3 py-2 text-sm font-medium text-muted transition hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      </AuthenticatedShell>
    )
  }

  if (!data || data.length === 0) {
    return (
      <AuthenticatedShell>
        <SellerAccountOnboarding />
      </AuthenticatedShell>
    )
  }

  return <>{children}</>
}