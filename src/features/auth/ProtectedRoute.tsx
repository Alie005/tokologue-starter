import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './auth-context'
import { ConfigurationNotice, LoadingScreen } from './AuthStatus'

export function ProtectedRoute() {
  const { status } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return <LoadingScreen />
  }
  if (status === 'unconfigured') {
    return <ConfigurationNotice />
  }
  if (status !== 'signed-in') {
    const from = `${location.pathname}${location.search}${location.hash}`
    return <Navigate to="/auth" replace state={{ from }} />
  }
  return <Outlet />
}