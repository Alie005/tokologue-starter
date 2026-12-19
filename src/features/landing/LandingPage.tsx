import { Link } from 'react-router-dom'
import { Store, UserRound } from 'lucide-react'

const sellerBenefits = [
  'Spin up your shop and get ready for buyers',
  "Show off what you're selling with photos, prices, and options",
  'Move orders from new requests to packed and fulfilled smoothly',
  'Check your plan, account settings, and past orders anytime',
]

const customerBenefits = [
  'Open a link from a trusted seller or browse shops right here',
  'See clear prices, photos, and live availability',
  'Add to your cart and check out as a guest',
  'Copy and share shop links with friends easily',
]

function BenefitsList({ items }: { items: string[] }) {
  return (
    <ul className="mt-5 space-y-3 text-sm leading-6 text-muted sm:text-base">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-3">
          <span className="mt-0.5 shrink-0 font-semibold text-brand" aria-hidden="true">•</span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}

export function LandingPage() {
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <main tabIndex={-1} className="mx-auto w-full max-w-6xl px-5 py-8 outline-none sm:px-7 md:px-9 md:py-12">
        <h1 className="mb-9 text-center text-3xl font-semibold tracking-tight text-ink sm:mb-12 md:text-4xl">
          Choose how to get started
        </h1>

        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 md:gap-10 lg:gap-16">
          <section aria-labelledby="seller-heading" className="rounded-2xl bg-white p-8 shadow-soft">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-dark" aria-hidden="true">
                <UserRound size={19} />
              </span>
              <h2 id="seller-heading" className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
                Sellers
              </h2>
            </div>
            <p className="mt-4 text-sm leading-6 text-muted sm:text-base sm:leading-7">
              Log in to run your shop without the chaos. Keep your items sorted, track every order, and handle your account—all in one clean spot.
            </p>
            <BenefitsList items={sellerBenefits} />
            <Link
              to="/auth"
              className="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-6 py-3 text-base font-semibold text-white transition hover:bg-brand-dark"
            >
              Seller sign-in <UserRound size={17} aria-hidden="true" />
            </Link>
          </section>

          <section aria-labelledby="customer-heading" className="rounded-2xl bg-brand-soft p-8 shadow-soft">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand text-white" aria-hidden="true">
                <Store size={19} />
              </span>
              <h2 id="customer-heading" className="text-xl font-semibold tracking-tight text-brand-dark sm:text-2xl">
                Customers
              </h2>
            </div>
            <p className="mt-4 text-sm leading-6 text-brand-dark/80 sm:text-base sm:leading-7">
              Skip account creation and jump straight to shopping. Open a link from a seller you trust, browse what's in stock, and order in seconds.
            </p>
            <BenefitsList items={customerBenefits} />
            <p className="mt-6 border-l-4 border-accent bg-white/50 px-4 py-3 text-sm leading-6 text-brand-dark sm:text-base">
              Heads up: Visit to pay and collect at the physical shop, or pay directly only if you trust the seller to deliver. Tokologue does not endorse any listed shops. Stay sharp!
            </p>
            <Link
              to="/discover"
              className="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-6 py-3 text-base font-semibold text-white transition hover:bg-brand-dark"
            >
              Browse shops <Store size={17} aria-hidden="true" />
            </Link>
          </section>

        </div>
      </main>
    </div>
  )
}
