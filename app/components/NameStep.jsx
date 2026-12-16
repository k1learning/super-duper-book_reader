'use client'

import React, { useState } from 'react'
import { Wordmark } from './Brand'
import { cleanName } from '../lib/profile'

// First-run step: ask what to call the reader. One field, prefilled from the
// sign-in name when there is one, and skippable. The answer is used in the
// greeting on Home and can be changed later in Settings.
export default function NameStep({ suggested = '', onSave }) {
  const [name, setName] = useState(suggested)
  const [saving, setSaving] = useState(false)

  const submit = async (value) => {
    setSaving(true)
    await onSave(cleanName(value))
  }

  return (
    <div className="auth-page name-step">
      <div className="auth-brand">
        <Wordmark />
      </div>
      <form
        className="card auth-card"
        onSubmit={(e) => {
          e.preventDefault()
          submit(name)
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
      >
        <div>
          <h1 className="page-title">What should we call you?</h1>
          <p className="meta" style={{ marginTop: 6 }}>
            We&apos;ll use it to greet you when you open your shelf. You can change it any time in Settings.
          </p>
        </div>
        <div className="field">
          <label htmlFor="reader-name">Your name</label>
          <input
            id="reader-name"
            className="input"
            autoComplete="given-name"
            autoFocus
            maxLength={40}
            placeholder="e.g. Maya"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-primary btn-lg" disabled={saving || !cleanName(name)}>
          {saving ? 'Saving…' : 'Continue'}
        </button>
        <button type="button" className="link-btn" style={{ alignSelf: 'center' }} disabled={saving} onClick={() => submit('')}>
          Skip for now
        </button>
      </form>
    </div>
  )
}
