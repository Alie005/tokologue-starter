import { Link } from 'react-router-dom'
import { useSellerTrialStatus } from './useSellerAccounts'

interface TrialBannerProps {
  sellerAccountId: string
}

/** Slim banner for Home; full trial detail lives on the Account page. */
export function TrialBanner({ sellerAccountId }: TrialBannerProps) {
  const trial = useSellerTrialStatus(sellerAccountId)

  if (trial.isLoading || trial.isError || !trial.data) return null

  if (trial.data.status === 'active') {
    const days = trial.data.daysRemaining ?? 0
    return (
      <p role="status" className="mb-6 rounded-2xl border border-brand/25 bg-brand-soft px-5 py-4 text-sm font-medium text-brand-dark">
        {days} {days === 1 ? 'day' : 'days'} left in your free trial.
      </p>
    )
  }

  if (trial.data.status === 'expired') {
    return (
      <p role="status" className="mb-6 rounded-2xl border border-line bg-white px-5 py-4 text-sm text-ink shadow-soft">
        Your free trial has ended. Your shops stay as they are — add a plan in{' '}
        <Link to="/workspace/billing" className="font-semibold text-brand-dark underline">
          Billing
        </Link>{' '}
        to keep this shop accepting orders.
      </p>
    )
  }

  return null
}
