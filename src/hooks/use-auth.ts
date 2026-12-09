'use client'

import { useEffect, useRef, useState } from 'react'
import { isAuthRetryableFetchError, type UserMetadata } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { clearAiResume } from '@/lib/practice-workspace/aiResume'
import {
  answerDraftsPresent,
  clearAllAnswerDrafts,
  clearPracticeDraftOwner,
  readPracticeDraftOwner,
  setPracticeDraftOwner,
} from '@/components/behavioral-v2/practiceDrafts'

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
      if (ownerKnown.current && owner.current !== next) clearAiResume(owner.current)
      const storedOwner = readPracticeDraftOwner()
      const memoryChanged = ownerKnown.current && owner.current !== null && owner.current !== next
      const storedChanged = next === null ? storedOwner !== null : storedOwner !== null && storedOwner !== next
      const unownedAuthenticated = next !== null && storedOwner === null && answerDraftsPresent()
      if (memoryChanged || storedChanged || unownedAuthenticated) {
        clearAllAnswerDrafts()
      }
      if (!answerDraftsPresent()) clearPracticeDraftOwner()
      setPracticeDraftOwner(next)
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
          const { data, error } = token ? await supabase.auth.getUser(token) : { data: { user: null }, error: null }
          if (!active) return
          if (error && isAuthRetryableFetchError(error)) {
            // A retryable transport failure is not a sign-out; keep the owner learned from the stored session.
            setUser(sessionData.session?.user ?? null)
            setLoading(false)
            return
          }
          observeOwner(data.user?.id ?? null)
          setUser(data.user)
          setLoading(false)
        } catch {
          if (!active) return
          // A transient verification failure is not a sign-out; keep the last known owner and drafts.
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
