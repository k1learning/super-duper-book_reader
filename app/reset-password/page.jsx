'use client'

import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import { getBrowserClient } from '../lib/supabase-ssr/browser'

// Reached from the password-reset email (via /auth/callback, which has
// already signed the user in with a short-lived recovery session).
export default function ResetPasswordPage() {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (password.length < 8) {
      setError('Use at least 8 characters for your password.')
      return
    }
    setLoading(true)
    const { error: err } = await getBrowserClient().auth.updateUser({ password })
    setLoading(false)
    if (err) {
      setError(err.message)
      return
    }
    router.replace('/')
    router.refresh()
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--color-bg)', padding: 24, fontFamily: 'Outfit, system-ui, sans-serif' }}>
      <form onSubmit={handleSubmit} style={{ width: '100%', maxWidth: 400, background: '#fff', border: '1px solid var(--color-border)', borderRadius: 16, padding: 32 }}>
        <h1 style={{ margin: 0, fontSize: 24, color: 'var(--color-text)' }}>Set a new password</h1>
        <p style={{ margin: '6px 0 20px', color: 'var(--color-text-light)', fontSize: 14 }}>Choose something you haven&apos;t used before.</p>
        {error && <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', padding: '10px 12px', borderRadius: 8, fontSize: 13, marginBottom: 16 }}>{error}</div>}
        <label htmlFor="password" style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>New password</label>
        <input id="password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--color-border)', fontSize: 15, marginBottom: 14 }} />
        <button type="submit" disabled={loading} style={{ width: '100%', padding: '11px 12px', borderRadius: 8, border: 'none', background: 'var(--color-action)', color: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
          {loading ? 'Saving…' : 'Save password'}
        </button>
      </form>
    </div>
  )
}
