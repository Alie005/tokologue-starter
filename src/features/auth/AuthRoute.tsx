import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './auth-context'
import { ConfigurationNotice, LoadingScreen } from './AuthStatus'

function safeDestination(from: string | undefined): string {
  if (!from) {
    return '/workspace'
  }
  try {
    const url = new URL(from, 'http://localhost')
    // Never bounce back to /auth (with or without search/hash).
    if (url.pathname === '/auth') {
      return '/workspace'
    }
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return '/workspace'
  }
}

export function AuthRoute() {
  const { status } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return <LoadingScreen />
  }
  if (status === 'unconfigured') {
    return <ConfigurationNotice />
  }
  if (status === 'signed-in') {
    const state = location.state as { from?: string } | null
    return <Navigate to={safeDestination(state?.from)} replace />
  }
  return <Outlet />
}