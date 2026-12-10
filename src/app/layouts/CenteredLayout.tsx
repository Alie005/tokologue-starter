import type { ReactNode } from 'react'

export function CenteredLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas px-5 py-10">
      <main tabIndex={-1} className="w-full max-w-md outline-none">
        {children}
      </main>
    </div>
  )
}
