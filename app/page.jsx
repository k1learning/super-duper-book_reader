export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import HomeClient from './HomeClient'
import { ensureSupabaseSetup } from './lib/supabase-setup'
import { createClient } from './lib/supabase-ssr/server'
import { isSupabaseConfigured } from './lib/supabase'

export default async function Home() {
  let setupWarning = null
  let user = null

  if (isSupabaseConfigured()) {
    const supabase = await createClient()
    const { data } = await supabase.auth.getUser()
    user = data?.user ?? null
    // The middleware already redirects signed-out visitors; this is a backstop.
    if (!user) redirect('/login')
  }

  try {
    const setup = await ensureSupabaseSetup()
    setupWarning = setup.ok ? null : setup.issues.join(' | ')
  } catch (err) {
    setupWarning = `Supabase setup check failed: ${err?.message || String(err)}`
  }

  return (
    <HomeClient
      setupWarning={setupWarning}
      user={user ? { id: user.id, email: user.email ?? '' } : null}
    />
  )
}
