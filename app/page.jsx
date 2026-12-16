export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import HomeClient from './HomeClient'
import { ensureSupabaseSetup } from './lib/supabase-setup'
import { createClient } from './lib/supabase-ssr/server'
import { isSupabaseConfigured } from './lib/supabase'
import { suggestedName } from './lib/profile'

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
              // What the reader asked us to call them (onboarding name step).
              // Before they've answered, fall back to their sign-in name.
              name: typeof meta.display_name === 'string' ? meta.display_name : String(meta.full_name || meta.name || '').trim(),
              nameAsked: typeof meta.display_name === 'string',
              // The name on the account itself (Google), for the account menu.
              accountName: String(meta.full_name || meta.name || '').trim(),
              suggestedName: suggestedName(meta),
              avatarUrl: meta.avatar_url || meta.picture || '',
            }
          : null
      }
    />
  )
}
