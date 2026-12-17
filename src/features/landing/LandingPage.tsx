import { Link } from 'react-router-dom'
import { Store, UserRound } from 'lucide-react'

export function LandingPage() {
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <header className="border-b border-line bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/60 sticky top-0 z-20">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 py-3 md:px-9 md:py-4">
          <Link
            to="/discover"
            className="inline-flex min-h-11 items-center gap-2 text-base font-bold tracking-tight text-ink"
          >
            <span className="grid h-8 w-8 place-items-center rounded-full bg-brand text-white" aria-hidden="true">
              <Store size={16} />
            </span>
            Tokologue
          </Link>
          <nav aria-label="Primary" className="flex items-center gap-3 sm:gap-4">
            <Link
              to="/auth"
              className="inline-flex min-h-11 items-center rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-canvas sm:text-base"
            >
              Seller sign in <UserRound size={17} aria-hidden="true" />
            </Link>
          </nav>
        </div>
      </header>

      <main tabIndex={-1} className="mx-auto w-full max-w-6xl px-5 py-8 md:px-9 md:py-12 outline-none">
        <h1 className="mb-8 text-center text-3xl font-semibold tracking-tight text-ink md:text-4xl">
          Choose how to get started
        </h1>

        <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
          {/* Seller Workspace column */}
          <section className="rounded-2xl border border-line bg-white p-6 shadow-soft lg:p-8 flex flex-col h-full">
            <div className="flex items-center gap-3 mb-2">
              <span
                className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-dark font-semibold"
                aria-hidden="true"
              >
                <UserRound size={18} />
              </span>
              <h2 className="text-xl font-semibold tracking-tight text-ink">Seller Workspace</h2>
            </div>
            <p className="mb-6 text-sm leading-6 text-muted">
              Sign in to manage your shops, products and orders. Set up your catalogue, review incoming orders and
              handle billing — all from one place.
            </p>
            <ul className="space-y-3 mb-8">
              <li className="flex items-start gap-2 text-sm text-muted">
                <span className="shrink-0 mt-0.5 text-brand">•</span>
                <span>Create and publish your shop</span>
              </li>
              <li className="flex items-start gap-2 text-sm text-muted">
                <span className="shrink-0 mt-0.5 text-brand">•</span>
                <span>Add products with photos, prices and variants</span>
              </li>
              <li className="flex items-start gap-2 text-sm text-muted">
                <span className="shrink-0 mt-0.5 text-brand">•</span>
                <span>Accept, process and complete customer orders</span>
              </li>
              <li className="flex items-start gap-2 text-sm text-muted">
                <span className="shrink-0 mt-0.5 text-brand">•</span>
                <span>Manage billing, subscriptions and sales records</span>
              </li>
            </ul>
            <Link
              to="/auth"
              className="mt-auto inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-6 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark"
            >
              Open Seller Workspace <UserRound size={17} aria-hidden="true" />
            </Link>
          </section>

          {/* Discover Space column */}
          <section className="rounded-2xl border border-line bg-white p-6 shadow-soft lg:p-8 flex flex-col h-full">
            <div className="flex items-center gap-3 mb-2">
              <span
                className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-dark font-semibold"
                aria-hidden="true"
              >
                <Store size={18} />
              </span>
              <h2 className="text-xl font-semibold tracking-tight text-ink">Discover Space</h2>
            </div>
            <p className="mb-6 text-sm leading-6 text-muted">
              Browse published shops and their products. No account needed — open a shop link, explore the catalogue
              and contact the seller directly.
            </p>
            <ul className="space-y-3 mb-8">
              <li className="flex items-start gap-2 text-sm text-muted">
                <span className="shrink-0 mt-0.5 text-brand">•</span>
                <span>Search and browse published shops</span>
              </li>
              <li className="flex items-start gap-2 text-sm text-muted">
                <span className="shrink-0 mt-0.5 text-brand">•</span>
                <span>View products, prices and availability</span>
              </li>
              <li className="flex items-start gap-2 text-sm text-muted">
                <span className="shrink-0 mt-0.5 text-brand">•</span>
                <span>Copy or share shop links with friends</span>
              </li>
              <li className="flex items-start gap-2 text-sm text-muted">
                <span className="shrink-0 mt-0.5 text-brand">•</span>
                <span>Add items to your cart and check out as a guest</span>
              </li>
            </ul>
            <Link
              to="/discover"
              className="mt-auto inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-6 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark"
            >
              Browse Shops <Store size={17} aria-hidden="true" />
            </Link>
          </section>
        </div>

        <p className="mt-12 text-center text-xs text-muted">
          Tokologue connects customers directly with sellers. We do not process payments or arrange delivery.
        </p>
      </main>

      <footer className="border-t border-line bg-white mt-auto">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-5 py-6 text-sm text-muted md:flex-row md:items-center md:justify-between md:px-9">
          <p className="max-w-xl leading-6">
            Tokologue connects customers directly with sellers. We do not process payments or arrange delivery.
          </p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-1">
            <Link to="/discover" className="font-semibold text-brand-dark hover:underline">
              Browse shops
            </Link>
            <Link to="/auth" className="font-semibold text-brand-dark hover:underline">
              Seller workspace
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  )
}
