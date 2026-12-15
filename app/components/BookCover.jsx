'use client'

import React from 'react'

// Warm, calm colours for books without a cover image.
const PALETTE = ['#7c5a3c', '#3f5e5a', '#5b4b7a', '#8a4a3a', '#35506e', '#6b6a3a', '#7a3f5c', '#4a5d3f']

function colourFor(id = '') {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

export default function BookCover({ book, thumb, missing = false }) {
  const src = thumb || book.coverUrl
  return (
    <div className="cover">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" />
      ) : (
        <div className="cover-fallback" style={{ background: colourFor(book.id) }} aria-hidden>
          <span>{book.title}</span>
          <small style={{ opacity: 0.8, fontFamily: 'var(--font-sans)', fontSize: 11 }}>{book.author}</small>
        </div>
      )}
      {missing && <div className="cover-missing">Not on this device</div>}
    </div>
  )
}
