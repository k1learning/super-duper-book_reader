'use client'

import React from 'react'

export function LogoMark({ size = 22 }) {
  return (
    <span className="logo-mark" aria-hidden>
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
        <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
      </svg>
    </span>
  )
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <LogoMark size={18} /> Bookwise
    </span>
  )
}
