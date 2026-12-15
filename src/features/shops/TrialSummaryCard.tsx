import { Link } from 'react-router-dom'
import { useSellerTrialStatus } from './useSellerAccounts'

interface TrialSummaryCardProps {
  sellerAccountId: string
}

function formatLocalDate(value: string | null): string {
  if (!value) return 'Not started'
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }).format(new Date(value))
}

export function TrialSummaryCard({ sellerAccountId }: TrialSummaryCardProps) {
  const trial = useSellerTrialStatus(sellerAccountId)

  return (
    <section
      className="mb-6 rounded-2xl border border-line bg-white p-5 shadow-soft"
      aria-labelledby="seller-trial-heading"
      aria-live="polite"
    >
      <h2 id="seller-trial-heading" className="font-semibold text-ink">
        Seller account trial
      </h2>
      {trial.isLoading ? (
        <p className="mt-2 text-sm text-muted" role="status">Loading account trial status…</p>
      ) : trial.isError ? (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {trial.error instanceof Error
            ? trial.error.message
            : 'Could not load the seller account trial status.'}
        </p>
      ) : trial.data ? (
        <div className="mt-2 text-sm text-muted">
          <p>
            Status:{' '}
            <span className="font-semibold text-ink">
              {trial.data.status === 'not_started'
                ? 'Not started'
                : trial.data.status === 'active'
                  ? 'Active'
                  : 'Expired'}
            </span>
          </p>
          <p className="mt-1">
            New trials are 28 days for your first published shop. Accounts that started under the
            earlier shared trial keep their original end date.
          </p>
          {trial.data.startedAt ? (
            <p className="mt-1">Started: {formatLocalDate(trial.data.startedAt)}</p>
          ) : null}
          {trial.data.endsAt ? (
            <p className="mt-1">Ends: {formatLocalDate(trial.data.endsAt)}</p>
          ) : null}
          {trial.data.status === 'active' ? (
            <p className="mt-1 font-medium text-brand-dark">
              {trial.data.daysRemaining} {trial.data.daysRemaining === 1 ? 'day' : 'days'} remaining.
            </p>
          ) : null}
          {trial.data.status === 'not_started' ? (
            <p className="mt-2">The trial begins when the first shop on this account is published.</p>
          ) : null}
          {trial.data.status === 'expired' ? (
            <p className="mt-2">
              Your shop lifecycle settings remain unchanged. Add a plan in{' '}
              <Link to="/workspace/billing" className="font-semibold text-brand-dark underline">
                Billing
              </Link>{' '}
              to keep accepting orders.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
