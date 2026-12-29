'use client'

import React, { useRef, useState } from 'react'

// The current page number, as a box you can type in. Enter (or leaving the
// box) jumps there, Esc cancels. Numbers past either end go to the nearest
// page.
export default function PageJump({ page, numPages, onJump, onDone, label }) {
  const [draft, setDraft] = useState(null) // null while not editing
  const cancelled = useRef(false)

  const commit = () => {
    const wanted = parseInt(draft, 10)
    setDraft(null)
    if (cancelled.current || !Number.isFinite(wanted)) return
    const target = Math.min(Math.max(1, wanted), numPages)
    if (target !== page) onJump(target)
  }

  return (
    <input
      type="text"
      inputMode="numeric"
      enterKeyHint="go"
      autoComplete="off"
      className="page-jump"
      aria-label={label}
      title="Type a page number and press Enter"
      style={{ '--digits': Math.max(2, String(numPages).length) }}
      value={draft ?? String(page)}
      onFocus={(e) => {
        cancelled.current = false
        setDraft(String(page))
        const el = e.target
        // After the click has placed the caret, so typing replaces the number.
        requestAnimationFrame(() => document.activeElement === el && el.select())
      }}
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        cancelled.current = e.key === 'Escape'
        e.target.blur()
        onDone?.()
      }}
      onBlur={commit}
    />
  )
}
