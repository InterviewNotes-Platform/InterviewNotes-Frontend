'use client'

import { useEffect, useState } from 'react'
import type { UserMetadata } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'

export type AuthDisplayUser = {
  email?: string
  user_metadata: UserMetadata
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function displayUserFromClaims(claims: Record<string, unknown> | undefined): AuthDisplayUser | null {
  if (!claims || typeof claims.sub !== 'string') return null
  return {
    email: typeof claims.email === 'string' ? claims.email : undefined,
    user_metadata: isRecord(claims.user_metadata) ? claims.user_metadata : {},
  }
}

export function useAuth() {
  const [user, setUser] = useState<AuthDisplayUser | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let unsubscribe: (() => void) | null = null

    try {
      const supabase = createClient()

      // getUser() holds the client-wide auth lock across its network request, which
      // delays the first getSession() token read used by API calls. getClaims()
      // verifies asymmetric JWTs locally, and its symmetric-key fallback passes the
      // token directly so the network verification does not hold that lock.
      supabase.auth.getClaims().then(({ data }) => {
        setUser(displayUserFromClaims(data?.claims))
        setLoading(false)
      })

      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        setUser(session?.user ?? null)
        setLoading(false)
      })

      unsubscribe = () => subscription.unsubscribe()
    } catch {
      queueMicrotask(() => {
        setUser(null)
        setLoading(false)
      })
    }

    return () => {
      if (unsubscribe) {
        unsubscribe()
      }
    }
  }, [])

  return { user, loading }
}
