'use client'

import React, { useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import BookCover from './BookCover'
import NoteItem from './NoteItem'
import ReconnectFile from './ReconnectFile'
import { useLibrary } from './LibraryContext'
import { classifyBooks, removeLocalCopy, updateBookDetails } from '../lib/db'
import { GENRES, MAX_GENRES_PER_BOOK } from '../lib/genres'
import { formatBytes } from '../lib/localFiles'
import { STATUS_LABELS, progressPercent, timeLeftLabel } from '../lib/reading'
import { useToast } from './Toast'

function EditDetails({ book, onDone }) {
  const [title, setTitle] = useState(book.title)
  const [author, setAuthor] = useState(book.author || '')
  const [error, setError] = useState('')
  const save = async (e) => {
    e.preventDefault()
    if (!title.trim()) {
      setError('Give the book a title.')
      return
    }
    await updateBookDetails(book.id, { title: title.trim(), author: author.trim() })
    onDone(true)
  }
  return (
    <form onSubmit={save} className="card" style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <div className="field">
        <label htmlFor="edit-title">Title</label>
        <input id="edit-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} aria-invalid={Boolean(error)} />
        {error && <span className="inline-error">{error}</span>}
      </div>
      <div className="field">
        <label htmlFor="edit-author">Author (optional)</label>
        <input id="edit-author" className="input" value={author} onChange={(e) => setAuthor(e.target.value)} />
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-ghost" onClick={() => onDone(false)}>Cancel</button>
        <button type="submit" className="btn btn-primary">Save</button>
      </div>
    </form>
  )
}

// Shows the book's sections; "Change" lets the reader pick them by hand,
// which stops Bookwise from re-sorting it.
function GenreEditor({ book, onSaved }) {
  const [editing, setEditing] = useState(false)
  const [picked, setPicked] = useState(book.genres || [])
  const [busy, setBusy] = useState(false)
  const toggle = (g) =>
    setPicked((p) => (p.includes(g) ? p.filter((x) => x !== g) : p.length >= MAX_GENRES_PER_BOOK ? p : [...p, g]))
  const save = async () => {
    setBusy(true)
    await updateBookDetails(book.id, { genres: picked })
    setBusy(false)
    setEditing(false)
    onSaved()
  }
  const resort = async () => {
    setBusy(true)
    await classifyBooks([book.id], { force: true })
    setBusy(false)
    onSaved()
  }
  if (!editing) {
    return (
      <div className="book-genres" style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="caption">Genre:</span>
        {book.genres?.length ? (
          book.genres.map((g) => <span key={g} className="chip" style={{ cursor: 'default' }}>{g}</span>)
        ) : (
          <span className="caption">{book.genreSource ? 'Unsorted' : 'Sorting…'}</span>
        )}
        <button type="button" className="link-btn" onClick={() => { setPicked(book.genres || []); setEditing(true) }}>
          Change
        </button>
        {book.genreSource === 'auto' && !book.genres?.length && (
          <button type="button" className="link-btn" disabled={busy} onClick={resort}>{busy ? 'Trying…' : 'Try again'}</button>
        )}
      </div>
    )
  }
  return (
    <div className="card" style={{ padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <span className="caption">Pick up to {MAX_GENRES_PER_BOOK} genres</span>
      <div className="genre-picker" role="group" aria-label="Genres">
        {GENRES.map((g) => (
          <button key={g} type="button" className="chip" aria-pressed={picked.includes(g)} onClick={() => toggle(g)}>{g}</button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>Cancel</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save}>Save genres</button>
      </div>
    </div>
  )
}

export default function BookDetailView({ bookId, onBack, onRead, onReadAt }) {
  const { books, sessions, thumbs, localFiles, refresh, removeBooks, removeNote, hasFile, status: libStatus } = useLibrary()
  const toast = useToast()
  const book = books.find((b) => b.id === bookId)
  const [editing, setEditing] = useState(false)

  const notes = useMemo(() => [...(book?.notes || [])].sort((a, b) => (a.page || 0) - (b.page || 0)), [book])

  if (!book) {
    return (
      <div className="page">
        <button type="button" className="btn btn-ghost back-link" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden /> Back
        </button>
        <p className="meta">{libStatus === 'loading' ? 'Loading…' : 'This book is no longer on your shelf.'}</p>
      </div>
    )
  }

  const pct = progressPercent(book)
  const started = book.currentPage > 1 || book.status === 'In Progress'
  const left = timeLeftLabel(book, sessions)
  const local = localFiles[book.id]
  const onDevice = hasFile(book)

  const changeStatus = async (value) => {
    await updateBookDetails(book.id, { status: value })
    refresh()
  }

  return (
    <div className="page">
      <button type="button" className="btn btn-ghost back-link" onClick={onBack}>
        <ArrowLeft size={18} aria-hidden /> Back
      </button>
      <div className="detail">
        <div className="detail-side">
          <BookCover book={book} thumb={thumbs[book.id]} missing={!onDevice} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', minWidth: 0 }}>
            <div className="field">
              <label htmlFor="book-status">Status</label>
              <select id="book-status" className="select" value={book.status} onChange={(e) => changeStatus(e.target.value)}>
                {Object.entries(STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>Edit details</button>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => { removeBooks([book.id]); onBack() }}>
              Remove from shelf
            </button>
          </div>
        </div>

        <div className="detail-main">
          {editing ? (
            <EditDetails book={book} onDone={(saved) => { setEditing(false); if (saved) refresh() }} />
          ) : (
            <div>
              <h1 className="detail-title">{book.title}</h1>
              {book.author && <p className="meta" style={{ fontSize: '1rem' }}>{book.author}</p>}
            </div>
          )}
          <GenreEditor key={`${book.id}:${(book.genres || []).join(',')}`} book={book} onSaved={refresh} />

          <div className="card" style={{ padding: 'var(--space-5)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {book.totalPages > 0 && (
              <div>
                <div className="meta" style={{ marginBottom: 6 }}>
                  {book.status === 'Read'
                    ? `Finished · ${book.totalPages} ${book.totalPages === 1 ? 'page' : 'pages'}`
                    : `Page ${book.currentPage} of ${book.totalPages}${left ? ` · ${left}` : ''}`}
                </div>
                <div className="progress-bar" aria-label={`${pct}% read`}>
                  <div style={{ width: `${pct}%` }} />
                </div>
              </div>
            )}
            {onDevice ? (
              <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary btn-lg" onClick={onRead}>
                  {started && book.status !== 'Read' ? `Continue on page ${book.currentPage}` : book.status === 'Read' ? 'Read again' : 'Start reading'}
                </button>
                {local && (
                  <span className="caption">
                    On this device · {formatBytes(local.size)} ·{' '}
                    <button
                      type="button"
                      className="link-btn"
                      style={{ fontWeight: 500 }}
                      onClick={async () => {
                        await removeLocalCopy(book.id)
                        await refresh()
                        toast('Removed the copy on this device. Your notes are safe.')
                      }}
                    >
                      Remove local copy
                    </button>
                  </span>
                )}
              </div>
            ) : (
              <ReconnectFile book={book} onConnected={refresh} />
            )}
          </div>

          <section>
            <div className="section-head">
              <h2 className="section-title">Your notes</h2>
              <span className="caption">{notes.length ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}` : ''}</span>
            </div>
            {notes.length === 0 ? (
              <p className="meta">No notes on this book yet. Open the notes panel while reading to add one on any page.</p>
            ) : (
              <ul className="note-list">
                {notes.map((n) => (
                  <NoteItem
                    key={n.id}
                    bookId={book.id}
                    note={n}
                    onGoToPage={onDevice ? (p) => onReadAt(p) : undefined}
                    onDelete={(note) => removeNote(book.id, note.id)}
                    onSaved={refresh}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
