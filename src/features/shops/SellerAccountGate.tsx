import type { ReactNode } from 'react'
import { AccountGateShell } from '../../app/layouts/AccountGateShell'
import { BrandLoader } from '../../components/brand/BrandLoader'
import { ErrorState } from '../../components/feedback/ErrorState'
import { SellerAccountOnboarding } from './SellerAccountOnboarding'
import { useSellerAccounts } from './useSellerAccounts'

export function SellerAccountGate({ children }: { children: ReactNode }) {
  const { data, isLoading, isError, refetch } = useSellerAccounts()

  if (isLoading) {
    return (
      <AccountGateShell>
        <BrandLoader inline />
      </AccountGateShell>
    )
  }

  if (isError) {
    return (
      <AccountGateShell>
        <div className="mx-auto max-w-md py-10">
          <ErrorState
            title="Couldn't load your seller account"
            message="Something went wrong while loading your account. Please try again."
            onRetry={() => void refetch()}
          />
        </div>
      </AccountGateShell>
    )
  }

  if (!data || data.length === 0) {
    return (
      <AccountGateShell>
        <SellerAccountOnboarding />
      </AccountGateShell>
    )
  }

  return <>{children}</>
}
