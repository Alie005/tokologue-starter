import type { ReactNode } from 'react'
import { SignOutButton } from '../auth/SignOutButton'

export function AuthenticatedShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="flex items-center justify-end px-5 py-3">
        <SignOutButton />
      </header>
      {children}
    </div>
  )
}