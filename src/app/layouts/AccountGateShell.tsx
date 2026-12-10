import type { ReactNode } from 'react'
import { SignOutButton } from '../../features/auth/SignOutButton'

export function AccountGateShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="flex items-center justify-end px-5 py-3">
        <SignOutButton />
      </header>
      <main tabIndex={-1} className="px-5 pb-10 outline-none">{children}</main>
    </div>
  )
}
