'use client'

import { createBrowserClient } from '@supabase/ssr'

let client = null

// Browser Supabase client. Shares the session cookie with the server, so
// uploads made here run as the signed-in user and are checked by Storage RLS.
export function getBrowserClient() {
  if (client) return client
  client = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
  return client
}
