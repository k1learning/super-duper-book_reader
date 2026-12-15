'use client'

import React, { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { getBrowserClient } from '../lib/supabase-ssr/browser'
import { Wordmark } from '../components/Brand'

const styles = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: 'var(--color-bg)',
    padding: 24,
    fontFamily: 'Outfit, system-ui, sans-serif',
  },
  card: {
    width: '100%',
    maxWidth: 400,
    background: 'var(--color-card-bg)',
    border: '1px solid var(--color-border)',
    borderRadius: 16,
    padding: 32,
    boxShadow: '0 10px 30px rgba(26,35,50,0.08)',
  },
  title: { margin: 0, fontSize: 26, fontWeight: 700, color: 'var(--color-text)' },
  sub: { margin: '6px 0 24px', color: 'var(--color-text-light)', fontSize: 14 },
  label: { display: 'block', fontSize: 13, fontWeight: 500, color: 'var(--color-text)', marginBottom: 6 },
  input: {
    width: '100%',
    boxSizing: 'border-box',
    padding: '10px 12px',
    borderRadius: 8,
    border: '1px solid var(--color-border)',
    fontSize: 15,
    marginBottom: 14,
    fontFamily: 'inherit',
  },
  primary: {
    width: '100%',
    padding: '11px 12px',
    borderRadius: 8,
    border: 'none',
    background: 'var(--color-action)',
    color: '#fff',
    fontSize: 15,
    fontWeight: 600,
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  google: {
    width: '100%',
    padding: '10px 12px',
    borderRadius: 8,
    border: '1px solid var(--color-border)',
    background: '#fff',
    color: 'var(--color-text)',
    fontSize: 15,
    fontWeight: 500,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    fontFamily: 'inherit',
  },
  divider: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    margin: '20px 0',
    color: 'var(--color-text-light)',
    fontSize: 12,
  },
  line: { flex: 1, height: 1, background: 'var(--color-border)' },
  link: {
    background: 'none',
    border: 'none',
    color: 'var(--color-action)',
    fontWeight: 600,
    cursor: 'pointer',
    padding: 0,
    fontSize: 14,
    fontFamily: 'inherit',
  },
  error: {
    background: '#fef2f2',
    border: '1px solid #fecaca',
    color: '#991b1b',
    padding: '10px 12px',
    borderRadius: 8,
    fontSize: 13,
    marginBottom: 16,
  },
  info: {
    background: '#f0fdf4',
    border: '1px solid #bbf7d0',
    color: '#166534',
    padding: '10px 12px',
    borderRadius: 8,
    fontSize: 13,
    marginBottom: 16,
  },
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

function LoginForm() {
  const router = useRouter()
  const params = useSearchParams()
  const initialMode = ['signup', 'forgot'].includes(params.get('mode')) ? params.get('mode') : 'signin'
  const [mode, setMode] = useState(initialMode) // 'signin' | 'signup' | 'forgot'
  const [showPassword, setShowPassword] = useState(false)
  const [awaitingConfirm, setAwaitingConfirm] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(params.get('error') || '')
  const [info, setInfo] = useState('')

  const callbackUrl = (next) => {
    const base = `${window.location.origin}/auth/callback`
    return next ? `${base}?next=${encodeURIComponent(next)}` : base
  }

  const switchMode = (next) => {
    setMode(next)
    setError('')
    setInfo('')
    setAwaitingConfirm(false)
  }

  const resend = async () => {
    setError('')
    setLoading(true)
    const { error: err } = await getBrowserClient().auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: callbackUrl() },
    })
    setLoading(false)
    if (err) setError(err.message)
    else setInfo('Sent again. Check your inbox and spam folder.')
  }

  const handleGoogle = async () => {
    setError('')
    setLoading(true)
    const supabase = getBrowserClient()
    const { error: err } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callbackUrl() },
    })
    if (err) {
      setError(err.message)
      setLoading(false)
    }
    // On success the browser is redirected to Google.
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setInfo('')
    setLoading(true)
    const supabase = getBrowserClient()
    try {
      if (mode === 'signin') {
        const { error: err } = await supabase.auth.signInWithPassword({ email, password })
        if (err) throw err
        router.replace('/')
        router.refresh()
        return
      }
      if (mode === 'signup') {
        if (password.length < 8) throw new Error('Use at least 8 characters for your password.')
        const { data, error: err } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: callbackUrl() },
        })
        if (err) throw err
        if (data.session) {
          // Email confirmation is turned off in Supabase: signed in already.
          router.replace('/')
          router.refresh()
          return
        }
        setInfo('Check your email for a link to finish signing up. If it isn’t there in a minute, look in your spam folder.')
        setAwaitingConfirm(true)
        return
      }
      if (mode === 'forgot') {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: callbackUrl('/reset-password'),
        })
        if (err) throw err
        setInfo('If that email has an account, a reset link is on its way.')
      }
    } catch (err) {
      setError(err?.message || 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const heading = {
    signin: ['Welcome back', 'Sign in to pick up where you left off.'],
    signup: ['Create your account', 'Free. Keep your PDFs, notes and progress in one calm place.'],
    forgot: ['Reset your password', "We'll email you a link to set a new one."],
  }[mode]

  return (
    <div className="auth-page">
      <div className="auth-brand">
        <Wordmark />
        <p>A calm, private home for the PDFs you already have.</p>
      </div>
      <div className="card auth-card">
        <h1 style={styles.title}>{heading[0]}</h1>
        <p style={styles.sub}>{heading[1]}</p>

        {error && <div style={styles.error} role="alert">{error}</div>}
        {info && <div style={styles.info} role="status">{info}</div>}

        {mode !== 'forgot' && (
          <>
            <button type="button" style={styles.google} onClick={handleGoogle} disabled={loading}>
              <GoogleIcon /> Continue with Google
            </button>
            <div style={styles.divider}>
              <span style={styles.line} /> or use email <span style={styles.line} />
            </div>
          </>
        )}

        <form onSubmit={handleSubmit}>
          <label style={styles.label} htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={styles.input}
          />
          {mode !== 'forgot' && (
            <>
              <label style={styles.label} htmlFor="password">Password</label>
              <div className="password-wrap">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  minLength={mode === 'signup' ? 8 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={styles.input}
                />
                <button
                  type="button"
                  className="password-toggle"
                  style={{ marginTop: -7 }}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </>
          )}
          <button type="submit" style={{ ...styles.primary, opacity: loading ? 0.7 : 1 }} disabled={loading}>
            {loading
              ? 'Please wait…'
              : mode === 'signin'
                ? 'Sign in'
                : mode === 'signup'
                  ? 'Create account'
                  : 'Send reset link'}
          </button>
        </form>

        {awaitingConfirm && (
          <p style={{ marginTop: 12, fontSize: 14, textAlign: 'center' }}>
            Didn&apos;t get it?{' '}
            <button type="button" style={styles.link} onClick={resend} disabled={loading}>Resend email</button>
          </p>
        )}

        {mode === 'signup' && (
          <p style={{ marginTop: 16, fontSize: 13, color: 'var(--color-text-light)', textAlign: 'center' }}>
            Your PDFs stay on your device. Your notes and progress are private to you. We never share or publish them.
          </p>
        )}

        <div style={{ marginTop: 20, fontSize: 14, color: 'var(--color-text-light)', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
          {mode === 'signin' && (
            <>
              <span>
                New here?{' '}
                <button type="button" style={styles.link} onClick={() => switchMode('signup')}>Create an account</button>
              </span>
              <button type="button" style={styles.link} onClick={() => switchMode('forgot')}>Forgot password?</button>
            </>
          )}
          {mode !== 'signin' && (
            <span>
              Already have an account?{' '}
              <button type="button" style={styles.link} onClick={() => switchMode('signin')}>Sign in</button>
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  )
}
