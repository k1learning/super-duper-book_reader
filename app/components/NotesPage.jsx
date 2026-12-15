'use client'

import React, { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { useLibrary } from './LibraryContext'
import { LoadError } from './Home'

function terms(query) {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Wraps every match of any term in <mark>.
export function Highlight({ text, query }) {
  const ts = terms(query)
  if (!ts.length) return text
  const re = new RegExp(`(${ts.map(escapeRegExp).join('|')})`, 'gi')
  return String(text)
    .split(re)
    .map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : <React.Fragment key={i}>{part}</React.Fragment>))
}

// Keyword search across every note in every book. Each result opens the
// reader on the note's page.
export default function NotesPage({ onReadAt }) {
  const { books, status, refresh } = useLibrary()
  const [query, setQuery] = useState('')

  const all = useMemo(
    () =>
      books
        .flatMap((b) => (b.notes || []).map((n) => ({ ...n, book: b })))
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
    [books]
  )

  const results = useMemo(() => {
    const ts = terms(query)
    if (!ts.length) return all
    return all.filter((n) => {
      const hay = `${n.content || ''} ${n.book.title} ${n.book.author || ''}`.toLowerCase()
      return ts.every((t) => hay.includes(t))
    })
  }, [all, query])

  if (status === 'error' && books.length === 0) return <LoadError onRetry={refresh} />

  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="page-header" style={{ marginBottom: 'var(--space-4)' }}>
        <div>
          <h1 className="page-title">Notes</h1>
          <p className="meta">
            {all.length === 0
              ? 'Everything you write while reading lands here.'
              : `${all.length} ${all.length === 1 ? 'note' : 'notes'} across ${new Set(all.map((n) => n.book.id)).size} ${new Set(all.map((n) => n.book.id)).size === 1 ? 'book' : 'books'}`}
          </p>
        </div>
      </div>
      <div className="search-box">
        <Search size={18} aria-hidden />
        <label htmlFor="notes-search" className="sr-only">Search your notes</label>
        <input
          id="notes-search"
          type="search"
          className="input"
          placeholder="Search your notes"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
      </div>

      {status === 'loading' ? (
        <div className="note-results">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 84 }} />)}
        </div>
      ) : all.length === 0 ? (
        <p className="meta" style={{ marginTop: 'var(--space-6)' }}>
          No notes yet. While reading, open the notes panel and write down a thought; it&apos;s saved with its page.
        </p>
      ) : results.length === 0 ? (
        <p className="meta" style={{ marginTop: 'var(--space-6)' }}>No notes match &ldquo;{query}&rdquo;.</p>
      ) : (
        <>
          {query.trim() && (
            <p className="meta" style={{ marginTop: 'var(--space-4)' }} aria-live="polite">
              {results.length} {results.length === 1 ? 'match' : 'matches'}
            </p>
          )}
          <ul className="note-results" style={{ listStyle: 'none' }}>
            {results.map((n) => (
              <li key={n.id}>
                <button type="button" className="note-result" onClick={() => onReadAt(n.book.id, n.page || 1)}>
                  <div className="note-result-meta">
                    <strong style={{ color: 'var(--color-text)' }}>
                      <Highlight text={n.book.title} query={query} />
                    </strong>{' '}
                    · page {n.page || 1}
                    {n.timestamp ? ` · ${new Date(n.timestamp).toLocaleDateString()}` : ''}
                  </div>
                  <div className="note-result-text">
                    <Highlight text={n.content || ''} query={query} />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
