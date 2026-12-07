'use client'

import { useEffect, useState } from 'react'
import type { UserMetadata } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'

export type AuthDisplayUser = {
  email?: string
  user_metadata: UserMetadata
}

export function useAuth() {
  const [user, setUser] = useState<AuthDisplayUser | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    let unsubscribe: (() => void) | null = null

    try {
      const supabase = createClient()

      void (async () => {
        try {
          const { data: sessionData } = await supabase.auth.getSession()
          const token = sessionData.session?.access_token
          // getUser() with no argument holds the client-wide auth lock across its
          // network request, delaying the first getSession() token read used by API
          // calls. Passing the token verifies the current user without taking that lock.
          const { data } = token ? await supabase.auth.getUser(token) : { data: { user: null } }
          if (!active) return
          setUser(data.user)
          setLoading(false)
        } catch {
          if (!active) return
          setUser(null)
          setLoading(false)
        }
      })()

      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        setUser(session?.user ?? null)
        setLoading(false)
      })

      unsubscribe = () => subscription.unsubscribe()
    } catch {
      queueMicrotask(() => {
        if (!active) return
        setUser(null)
        setLoading(false)
      })
    }

    return () => {
      active = false
      if (unsubscribe) {
        unsubscribe()
      }
    }
  }, [])

  return { user, loading }
}
