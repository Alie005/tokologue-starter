import { Outlet } from 'react-router-dom'

export function StorefrontLayout() {
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <main tabIndex={-1} className="mx-auto w-full max-w-6xl px-5 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] outline-none md:px-9 md:py-10">
        <Outlet />
      </main>
    </div>
  )
}
