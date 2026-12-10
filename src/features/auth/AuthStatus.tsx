import { BrandLoader } from '../../components/brand/BrandLoader'
import { CenteredLayout } from '../../app/layouts/CenteredLayout'

export function LoadingScreen() {
  return <BrandLoader />
}

export function ConfigurationNotice() {
  return (
    <CenteredLayout>
      <div className="rounded-2xl border border-line bg-white p-6 text-center shadow-soft">
        <h1 className="text-lg font-semibold">Supabase is not configured</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          Set <code className="rounded bg-canvas px-1 py-0.5 text-xs">VITE_SUPABASE_URL</code> and{' '}
          <code className="rounded bg-canvas px-1 py-0.5 text-xs">VITE_SUPABASE_ANON_KEY</code> in{' '}
          <code className="rounded bg-canvas px-1 py-0.5 text-xs">.env.local</code> to enable seller authentication.
        </p>
      </div>
    </CenteredLayout>
  )
}
