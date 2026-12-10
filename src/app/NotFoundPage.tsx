import { Link } from 'react-router-dom'
import { CenteredLayout } from './layouts/CenteredLayout'

export function NotFoundPage() {
  return (
    <CenteredLayout>
      <section className="rounded-2xl border border-line bg-white p-6 text-center shadow-soft md:p-8" aria-labelledby="not-found-heading">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">Tokologue</p>
        <h1 id="not-found-heading" className="mt-2 text-2xl font-semibold tracking-tight">Page not found</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          The page you’re looking for doesn’t exist or may have moved.
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          Go to Tokologue home
        </Link>
      </section>
    </CenteredLayout>
  )
}
