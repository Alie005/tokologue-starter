import { createContext, useContext } from 'react'
import type { Session, User } from '@supabase/supabase-js'

export type AuthStatus = 'loading' | 'unconfigured' | 'signed-out' | 'signed-in'

export interface AuthState {
  session: Session | null
  user: User | null
  status: AuthStatus
  isLoading: boolean
  error: Error | null
}

export interface SignUpResult {
  error: Error | null
  requiresEmailConfirmation: boolean
}

export interface AuthActions {
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>
  signUp: (email: string, password: string) => Promise<SignUpResult>
  signOut: () => Promise<{ error: Error | null }>
}

export type AuthContextValue = AuthState & AuthActions

export const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}