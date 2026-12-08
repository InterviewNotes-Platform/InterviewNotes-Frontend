'use client'

import { useEffect, useRef, useState } from 'react'
import type { UserMetadata } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { clearAllAnswerDrafts } from '@/components/behavioral-v2/practiceDrafts'

export type AuthDisplayUser = {
  email?: string
  user_metadata: UserMetadata
}

export function useAuth() {
  const [user, setUser] = useState<AuthDisplayUser | null>(null)
  const [loading, setLoading] = useState(true)
  const owner = useRef<string | null>(null)
  const ownerKnown = useRef(false)

  useEffect(() => {
    const observeOwner = (next: string | null) => {
      if (ownerKnown.current && owner.current !== null && owner.current !== next) {
        clearAllAnswerDrafts()
      }
      owner.current = next
      ownerKnown.current = true
    }
    let active = true
    let unsubscribe: (() => void) | null = null

    try {
      const supabase = createClient()

      void (async () => {
        try {
          const { data: sessionData } = await supabase.auth.getSession()
          observeOwner(sessionData.session?.user?.id ?? null)
          const token = sessionData.session?.access_token
          // getUser() with no argument holds the client-wide auth lock across its
          // network request, delaying the first getSession() token read used by API
          // calls. Passing the token verifies the current user without taking that lock.
          const { data } = token ? await supabase.auth.getUser(token) : { data: { user: null } }
          if (!active) return
          observeOwner(data.user?.id ?? null)
          setUser(data.user)
          setLoading(false)
        } catch {
          if (!active) return
          observeOwner(null)
          setUser(null)
          setLoading(false)
        }
      })()

      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        observeOwner(session?.user.id ?? null)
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
