'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import NoteItem from '../NoteItem'
import { addNote } from '../../lib/db'
import { useLibrary } from '../LibraryContext'

const draftKey = (bookId) => `bookwise:draft:${bookId}`

// The one place to write notes: every note belongs to the page you're on,
// and every note on this book is listed here. Click a note to jump to it.
export default function ReaderNotes({ book, page, open, onClose, onGoToPage }) {
  const { refresh, removeNote } = useLibrary()
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState(null)

  // Keep an unsaved draft if the reader closes the panel or the tab.
  useEffect(() => {
    try {
      setText(localStorage.getItem(draftKey(book.id)) || '')
    } catch {
      // ignore
    }
  }, [book.id])
  useEffect(() => {
    try {
      if (text) localStorage.setItem(draftKey(book.id), text)
      else localStorage.removeItem(draftKey(book.id))
    } catch {
      // ignore
    }
  }, [text, book.id])

  const notes = useMemo(() => [...(book.notes || [])].sort((a, b) => (a.page || 0) - (b.page || 0) || (a.timestamp || 0) - (b.timestamp || 0)), [book.notes])
  const onThisPage = notes.filter((n) => n.page === page).length

  const save = async () => {
    const value = text.trim()
    if (!value) return
    setSaving(true)
    await addNote(book.id, page, value)
    setText('')
    setSaving(false)
    setSavedAt(Date.now())
    refresh()
  }

  useEffect(() => {
    if (!savedAt) return undefined
    const t = setTimeout(() => setSavedAt(null), 2500)
    return () => clearTimeout(t)
  }, [savedAt])

  return (
    <>
      <div className={`reader-notes-backdrop${open ? ' open' : ''}`} onClick={onClose} aria-hidden />
      <aside className={`reader-notes${open ? ' open' : ''}`} aria-label="Notes" hidden={!open ? undefined : undefined}>
        <div className="reader-notes-head">
          <strong>Notes</strong>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close notes">
            <X size={18} />
          </button>
        </div>
        <div className="reader-notes-compose">
          <label htmlFor="note-compose" style={{ fontWeight: 600, fontSize: 'var(--text-meta)' }}>
            Add a note on page {page}
          </label>
          <textarea
            id="note-compose"
            className="textarea"
            placeholder="A thought, a quote, a question…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save()
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span className="caption" aria-live="polite">
              {savedAt ? 'Saved' : onThisPage ? `${onThisPage} ${onThisPage === 1 ? 'note' : 'notes'} on this page` : 'Ctrl + Enter to save'}
            </span>
            <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving || !text.trim()}>
              {saving ? 'Saving…' : 'Save note'}
            </button>
          </div>
        </div>
        <div className="reader-notes-list">
          {notes.length === 0 ? (
            <p className="meta">Notes you write here are saved with their page, and you can search them all from Notes.</p>
          ) : (
            <ul className="note-list">
              {notes.map((n) => (
                <NoteItem
                  key={n.id}
                  bookId={book.id}
                  note={n}
                  current={n.page === page}
                  onGoToPage={onGoToPage}
                  onDelete={(note) => removeNote(book.id, note.id)}
                  onSaved={refresh}
                />
              ))}
            </ul>
          )}
        </div>
      </aside>
    </>
  )
}
