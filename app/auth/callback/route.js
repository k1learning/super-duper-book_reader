import { NextResponse } from 'next/server'
import { createClient } from '../../lib/supabase-ssr/server'

// Landing point for Google sign-in, email confirmation links, and password
// reset links. Exchanges the one-time code for a session cookie.
export async function GET(request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = searchParams.get('next')
  // Only allow same-site relative redirects.
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/'

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(`${origin}${safeNext}`)
    }
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(error.message)}`
    )
  }

  const errorDescription = searchParams.get('error_description') || 'Sign-in link is invalid or expired.'
  return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(errorDescription)}`)
}
