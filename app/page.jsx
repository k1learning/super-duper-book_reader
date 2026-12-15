export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import HomeClient from './HomeClient'
import { ensureSupabaseSetup } from './lib/supabase-setup'
import { createClient } from './lib/supabase-ssr/server'
import { isSupabaseConfigured } from './lib/supabase'

export default async function Home() {
  let user = null

  if (isSupabaseConfigured()) {
    const supabase = await createClient()
    const { data } = await supabase.auth.getUser()
    user = data?.user ?? null
    // The middleware already redirects signed-out visitors; this is a backstop.
    if (!user) redirect('/login')
  }

  // Setup problems are for the developer, not the reader: log them on the
  // server instead of showing a banner.
  try {
    const setup = await ensureSupabaseSetup()
    if (!setup.ok) console.warn('[Bookwise] Supabase setup issues:', setup.issues.join(' | '))
  } catch (err) {
    console.warn('[Bookwise] Supabase setup check failed:', err?.message || String(err))
  }

  const meta = user?.user_metadata || {}
  return (
    <HomeClient
      user={
        user
          ? {
              id: user.id,
              email: user.email ?? '',
              // Google sign-in fills full_name/name; email sign-ups may have neither.
              name: String(meta.full_name || meta.name || '').trim(),
              avatarUrl: meta.avatar_url || meta.picture || '',
            }
          : null
      }
    />
  )
}
