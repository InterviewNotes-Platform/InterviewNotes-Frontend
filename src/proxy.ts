import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { getSupabaseEnv, hasSupabaseEnv } from '@/lib/supabase/env'
import { coldStartGate } from '@/lib/coldStart'
import { applySecurityHeaders } from '@/lib/security/headers'

export async function proxy(request: NextRequest) {
  const starting = await coldStartGate(request.method, request.nextUrl.pathname, {
    API_URL: process.env.API_URL,
    API_WAKE_BUDGET_MS: process.env.API_WAKE_BUDGET_MS,
    API_WAKE_FRESH_MS: process.env.API_WAKE_FRESH_MS,
  // Proxy never sees the `rsc` header (Next strips Flight headers), so an in-app fetch is told apart by Sec-Fetch-Dest.
  }, request.headers.get('sec-fetch-dest') === 'empty')
  if (starting) return applySecurityHeaders(starting)

  if (!hasSupabaseEnv()) {
    return applySecurityHeaders(NextResponse.next({ request }))
  }
  const { url, anonKey } = getSupabaseEnv()

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    url,
    anonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Refresh the session token if expired. Must not use getSession() here as it reads
  // from cookies without verifying them. getClaims() verifies asymmetric JWTs locally
  // against the cached JWKS; symmetric-key projects fall back to the Auth server.
  await supabase.auth.getClaims()

  return applySecurityHeaders(supabaseResponse)
}

export const config = {
  matcher: [
    // Skip Next.js internals and static files
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
