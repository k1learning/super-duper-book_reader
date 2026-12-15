'use client'

import React, { useRef, useState } from 'react'
import { reconnectFile } from '../lib/db'

// Shown when a book's PDF isn't on this device (new device, cleared browser
// storage, or removed copy). Notes and progress are safe in the account; the
// reader just needs to point Bookwise at the file again.
export default function ReconnectFile({ book, onConnected, dark = false }) {
  const inputRef = useRef(null)
  const [pending, setPending] = useState(null) // a file that didn't match
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const attempt = async (file, force = false) => {
    setError('')
    setBusy(true)
    try {
      const res = await reconnectFile(book, file, { force })
      if (res.ok) {
        setPending(null)
        onConnected?.()
      } else {
        setPending(file)
      }
    } catch (err) {
      setError(err.message || 'Could not use this file.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: dark ? 'center' : 'flex-start' }}>
      <strong>This book&apos;s file isn&apos;t on this device.</strong>
      <span className={dark ? 'meta' : 'meta'}>
        Your notes and progress are safe. Add {book.fileName ? <em>{book.fileName}</em> : 'the PDF'} again to keep reading.
      </span>
      {pending ? (
        <div className="notice notice-warn" role="alert" style={{ color: '#78350f' }}>
          <p style={{ marginBottom: 8 }}>
            This looks like a different file or edition. Page numbers may not match your notes. Use it anyway?
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => attempt(pending, true)} disabled={busy}>
              Use this file
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setPending(null); inputRef.current?.click() }}>
              Choose another
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? 'Checking…' : 'Add the PDF again'}
        </button>
      )}
      {error && <span className="inline-error" role="alert" style={dark ? { color: '#fca5a5' } : undefined}>{error}</span>}
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) attempt(f)
        }}
      />
    </div>
  )
}
