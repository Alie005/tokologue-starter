import { PageHeader } from '../../components/ui/PageHeader'
import { useAuth } from '../auth/auth-context'
import { SellerIdCard } from './SellerIdCard'
import { TrialSummaryCard } from './TrialSummaryCard'
import { useSellerAccounts } from './useSellerAccounts'

export function AccountPage() {
  const { user } = useAuth()
  const { data: sellerAccounts = [], isLoading } = useSellerAccounts()
  const primaryAccount = sellerAccounts[0] ?? null

  return (
    <div className="max-w-3xl">
      <PageHeader title="Account" description="Your sign-in and seller account details." />
      <section className="mb-7 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="signed-in-heading">
        <h2 id="signed-in-heading" className="text-sm font-semibold text-ink">Signed in as</h2>
        <p className="mt-1 truncate text-sm text-muted">{user?.email ?? 'Signed-in seller'}</p>
        {primaryAccount ? (
          <p className="mt-1 text-sm text-muted">
            Business account: <span className="font-medium text-ink">{primaryAccount.name}</span>
          </p>
        ) : null}
      </section>
      <SellerIdCard sellerAccounts={sellerAccounts} isLoading={isLoading} />
      {primaryAccount ? <TrialSummaryCard sellerAccountId={primaryAccount.id} /> : null}
    </div>
  )
}
