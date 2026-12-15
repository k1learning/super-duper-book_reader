'use client'

import React, { useEffect, useState } from 'react'
import Dialog from './Dialog'
import { useLibrary } from './LibraryContext'
import { useToast } from './Toast'
import { deleteAllMyData, removeLocalCopy } from '../lib/db'
import { estimateStorage, formatBytes } from '../lib/localFiles'

function exportNotesMarkdown(books) {
  const withNotes = books.filter((b) => (b.notes || []).length > 0)
  const lines = [`# My Bookwise notes`, ``, `Exported ${new Date().toLocaleString()}`, ``]
  for (const b of withNotes) {
    lines.push(`## ${b.title}${b.author ? ` (${b.author})` : ''}`, '')
    for (const n of [...b.notes].sort((x, y) => (x.page || 0) - (y.page || 0))) {
      lines.push(`**Page ${n.page || 1}**`, '', n.content || '', '')
    }
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `bookwise-notes-${new Date().toISOString().slice(0, 10)}.md`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return withNotes.reduce((n, b) => n + b.notes.length, 0)
}

export default function SettingsDialog({ user, onClose, onSignOut }) {
  const { books, localFiles, refresh } = useLibrary()
  const toast = useToast()
  const [estimate, setEstimate] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    estimateStorage().then(setEstimate)
  }, [localFiles])

  const onDevice = books.filter((b) => localFiles[b.id])
  const localBytes = onDevice.reduce((n, b) => n + (localFiles[b.id]?.size || 0), 0)

  return (
    <Dialog title="Settings" onClose={onClose}>
      <section className="settings-section">
        <h3>Account</h3>
        <span className="meta">Signed in as {user?.name ? `${user.name} (${user.email})` : user?.email}</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={() => onSignOut({ removeLocalData: false })}>
            Sign out
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => onSignOut({ removeLocalData: true })}>
            Sign out and remove books from this device
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h3>Books on this device</h3>
        <span className="meta">
          {onDevice.length} {onDevice.length === 1 ? 'book' : 'books'} · {formatBytes(localBytes)}
          {estimate?.quota ? ` · ${formatBytes(estimate.quota)} available to this site` : ''}
        </span>
        <span className="caption">
          Your PDFs are kept only in this browser. Removing a copy keeps your notes and progress; add the file again any time.
        </span>
        {onDevice.length > 0 && (
          <div className="storage-list">
            {onDevice.map((b) => (
              <div key={b.id} className="storage-row">
                <span title={b.title}>{b.title}</span>
                <span className="caption">{formatBytes(localFiles[b.id].size)}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={async () => {
                    await removeLocalCopy(b.id)
                    await refresh()
                  }}
                >
                  Remove copy
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="settings-section">
        <h3>Your notes</h3>
        <span className="meta">Download every note as a Markdown file, grouped by book and page.</span>
        <div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              const n = exportNotesMarkdown(books)
              toast(n ? `Exported ${n} ${n === 1 ? 'note' : 'notes'}` : 'No notes to export yet')
            }}
          >
            Export my notes
          </button>
        </div>
      </section>

      <section className="settings-section">
        <h3>Privacy</h3>
        <span className="meta">
          Bookwise never uploads your PDFs. Your notes, reading progress and reading sessions are stored in your account and
          only you can see them. Nothing is shared or published. Bookwise is free.
        </span>
      </section>

      <section className="settings-section">
        <h3>Delete my data</h3>
        <span className="meta">Removes every book, note and reading session from your account and this device.</span>
        <div className="field">
          <label htmlFor="confirm-delete">Type DELETE to confirm</label>
          <input id="confirm-delete" className="input" value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} autoComplete="off" />
        </div>
        {error && <span className="inline-error" role="alert">{error}</span>}
        <div>
          <button
            type="button"
            className="btn btn-danger"
            disabled={confirmDelete !== 'DELETE' || deleting}
            onClick={async () => {
              setDeleting(true)
              setError('')
              try {
                await deleteAllMyData()
                await refresh()
                toast('All your data has been deleted.')
                onClose()
              } catch (err) {
                setError(err.message || 'Could not delete your data. Try again.')
              } finally {
                setDeleting(false)
              }
            }}
          >
            {deleting ? 'Deleting…' : 'Delete everything'}
          </button>
        </div>
      </section>
    </Dialog>
  )
}
