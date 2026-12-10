import { useState } from 'react'
import { ArrowRight, Check, Plus, Settings2, Store } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Drawer } from '../../components/ui/Drawer'
import { useAuth } from '../auth/auth-context'
import { useSellerCatalogue } from '../products/useProducts'
import { ShopCreationForm } from './ShopCreationForm'
import { TrialBanner } from './TrialBanner'
import { checklistFor, nextStepFor } from './homeNextStep'
import { useCurrentShop } from './useCurrentShop'
import { useSellerAccounts } from './useSellerAccounts'

export function HomePage() {
  const { user } = useAuth()
  const { data: sellerAccounts = [] } = useSellerAccounts()
  const { shopId, shop: currentShop, shops, isLoading: shopsLoading } = useCurrentShop()
  const catalogueQuery = useSellerCatalogue(shopId, { page: 0, pageSize: 1 })
  const [isCreatingShop, setIsCreatingShop] = useState(false)

  const primaryAccount = sellerAccounts[0] ?? null
  const productCount = catalogueQuery.data?.totalCount ?? 0
  const hasPublishedShop = shops.some((shop) => shop.status === 'published')
  const nextStep = nextStepFor({ shopCount: shops.length, hasPublishedShop, productCount })
  const checklist = checklistFor({ shopCount: shops.length, hasPublishedShop, productCount })
  const completedSteps = checklist.filter((step) => step.state === 'done').length

  const nextStepHref =
    nextStep.kind === 'add-product' || nextStep.kind === 'publish-shop'
      ? `/workspace/shops/${shopId}/products`
      : nextStep.kind === 'share-shop'
        ? `/workspace/shops/${shopId}`
        : null

  return (
    <div>
      {primaryAccount ? <TrialBanner sellerAccountId={primaryAccount.id} /> : null}

      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-brand">Your workspace</p>
          <h1 className="text-3xl font-semibold tracking-tight md:text-[2.15rem]">Good things start here.</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted">Set up your first shop, add products and get ready to receive orders.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            aria-expanded={isCreatingShop}
            onClick={() => setIsCreatingShop((open) => !open)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-dark sm:text-sm"
          >
            <Plus size={17} aria-hidden="true" /> Create a shop
          </button>
          <Link
            to="/workspace/shops"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-3 text-base font-semibold text-ink transition hover:bg-canvas sm:text-sm"
          >
            <Store size={17} aria-hidden="true" /> View your shops
          </Link>
        </div>
      </div>

      <Drawer open={isCreatingShop} title="Create a shop" onClose={() => setIsCreatingShop(false)}>
        <ShopCreationForm sellerAccounts={sellerAccounts} onClose={() => setIsCreatingShop(false)} />
      </Drawer>

      <section className="mb-8 rounded-2xl bg-brand p-6 text-white shadow-soft md:p-7" aria-labelledby="next-step-heading">
        <div className="mb-4 flex items-center justify-between">
          <span className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-medium tracking-wide text-white/90">NEXT STEP</span>
          <Settings2 size={18} className="text-white/70" aria-hidden="true" />
        </div>
        {shopsLoading ? (
          <p role="status" className="text-sm text-white/85">Loading your workspace…</p>
        ) : (
          <>
            <h2 id="next-step-heading" className="max-w-md text-2xl font-semibold leading-tight tracking-tight">{nextStep.title}</h2>
            <p className="mt-3 max-w-xl text-sm leading-6 text-white/75">{nextStep.description}</p>
            {nextStep.kind === 'create-shop' ? (
              <button
                type="button"
                onClick={() => setIsCreatingShop(true)}
                className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 py-3 text-base font-semibold text-brand-dark shadow-sm transition hover:bg-brand-soft sm:text-sm"
              >
                Create your shop <ArrowRight size={16} aria-hidden="true" />
              </button>
            ) : nextStepHref ? (
              <Link
                to={nextStepHref}
                className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 py-3 text-base font-semibold text-brand-dark shadow-sm transition hover:bg-brand-soft sm:text-sm"
              >
                {nextStep.kind === 'add-product' ? 'Add a product' : nextStep.kind === 'publish-shop' ? 'Go to your shop' : 'Open your shop'}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ) : null}
            {currentShop && nextStep.kind !== 'create-shop' ? (
              <p className="mt-4 text-xs text-white/70">For {currentShop.name}</p>
            ) : null}
          </>
        )}
      </section>

      {user?.app_metadata?.platform_role === 'platform_moderator' ? (
        <Link to="/workspace/moderation" className="mb-6 inline-block text-sm font-semibold text-brand-dark underline">
          Open platform moderation
        </Link>
      ) : null}

      <section id="getting-started" className="rounded-2xl border border-line bg-white p-6 shadow-soft md:p-7" aria-labelledby="getting-started-heading">
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <h2 id="getting-started-heading" className="font-semibold">Getting started</h2>
            <p className="mt-1 text-sm text-muted">A simple path from setup to your first order.</p>
          </div>
          <span className="shrink-0 rounded-full bg-[#f5f4ef] px-3 py-1 text-xs font-medium text-muted">
            {completedSteps} of 3 complete
          </span>
        </div>
        <div className="space-y-5">
          {checklist.map((step, index) => (
            <div key={step.title} className="flex gap-4">
              <span
                aria-hidden="true"
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-xs font-semibold ${
                  step.state === 'done'
                    ? 'bg-brand text-white'
                    : step.state === 'current'
                      ? 'bg-brand-soft text-brand-dark'
                      : 'bg-canvas text-muted'
                }`}
              >
                {step.state === 'done' ? <Check size={15} /> : `0${index + 1}`}
              </span>
              <div className="min-w-0 pt-0.5">
                <p className="text-sm font-semibold">
                  {step.title}
                  {step.state === 'coming-soon' ? (
                    <span className="ml-2 rounded-full bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">Coming soon</span>
                  ) : null}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted">{step.description}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
