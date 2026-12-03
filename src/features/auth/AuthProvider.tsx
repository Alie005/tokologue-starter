import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import {
  AuthContext,
  type AuthContextValue,
  type AuthState,
  type SignUpResult,
} from './auth-context'

const UNCONFIGURED_ERROR = new Error('Supabase is not configured.')

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => ({
    session: null,
    user: null,
    status: isSupabaseConfigured ? 'loading' : 'unconfigured',
    isLoading: isSupabaseConfigured,
    error: null,
  }))
  const lastKey = useRef('')
  const eventSeen = useRef(false)

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      return
    }

    let active = true

    const apply = (session: Session | null) => {
      if (!active) {
        return
      }
      const key = session ? `${session.access_token}:${session.user.id}` : 'signed-out'
      if (key === lastKey.current) {
        return
      }
      lastKey.current = key
      setState({
        session,
        user: session?.user ?? null,
        status: session ? 'signed-in' : 'signed-out',
        isLoading: false,
        error: null,
      })
    }

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active || eventSeen.current) {
        return
      }
      if (error) {
        setState((previous) => ({
          ...previous,
          status: 'signed-out',
          isLoading: false,
          error,
        }))
        return
      }
      apply(data.session)
    })

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      eventSeen.current = true
      apply(session)
    })

    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    if (!isSupabaseConfigured || !supabase) {
      return { error: UNCONFIGURED_ERROR }
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return { error: error ?? null }
  }, [])

  const signUp = useCallback(async (email: string, password: string): Promise<SignUpResult> => {
    if (!isSupabaseConfigured || !supabase) {
      return { error: UNCONFIGURED_ERROR, requiresEmailConfirmation: false }
    }
    const { data, error } = await supabase.auth.signUp({ email, password })
    if (error) {
      return { error, requiresEmailConfirmation: false }
    }
    // When email confirmation is required, signUp returns a user but no session.
    return { error: null, requiresEmailConfirmation: !data.session }
  }, [])

  const signOut = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      return { error: UNCONFIGURED_ERROR }
    }
    const { error } = await supabase.auth.signOut()
    return { error: error ?? null }
  }, [])

  const value: AuthContextValue = { ...state, signIn, signUp, signOut }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}