import { Outlet } from 'react-router-dom'

export function AuthLayout() {
  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-brand p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-2xl bg-white/15 text-lg font-bold" aria-hidden="true">t</span>
          <span className="text-lg font-semibold tracking-tight">tokologue</span>
        </div>
        <div>
          <h2 className="max-w-xs text-2xl font-semibold leading-tight tracking-tight">
            Your catalogue. Your customers. Your way.
          </h2>
          <p className="mt-3 max-w-sm text-sm leading-6 text-white/75">
            Tokologue gives your business a clear place to show products and manage incoming orders.
          </p>
        </div>
      </div>

      <main tabIndex={-1} className="flex items-center justify-center px-5 py-10 outline-none">
        <div className="w-full max-w-sm">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
