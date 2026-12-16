'use client'

import React, { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import BookCard from './BookCard'
import { LoadError, ShelfSkeleton } from './Home'
import { useLibrary } from './LibraryContext'
import { updateBooksStatus } from '../lib/db'
import { STATUS_LABELS } from '../lib/reading'
import { GENRES } from '../lib/genres'

const UNSORTED = 'unsorted'
const genreRank = (b) => (b.genres?.length ? GENRES.indexOf(b.genres[0]) : GENRES.length)

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'In Progress', label: STATUS_LABELS['In Progress'] },
  { id: 'To Read', label: STATUS_LABELS['To Read'] },
  { id: 'Read', label: STATUS_LABELS.Read },
  { id: 'Paused', label: STATUS_LABELS.Paused },
  { id: 'missing', label: 'Not on this device' },
]

const SORTS = {
  recent: { label: 'Last opened', fn: (a, b) => Math.max(b.lastOpenedAt || 0, b.addedAt || 0) - Math.max(a.lastOpenedAt || 0, a.addedAt || 0) },
  added: { label: 'Date added', fn: (a, b) => (b.addedAt || 0) - (a.addedAt || 0) },
  title: { label: 'Title', fn: (a, b) => a.title.localeCompare(b.title) },
  genre: { label: 'Genre', fn: (a, b) => genreRank(a) - genreRank(b) || a.title.localeCompare(b.title) },
}

export default function Shelf({ onRead, onOpenDetail, onAdd }) {
  const { books, thumbs, status, refresh, removeBooks, hasFile } = useLibrary()
  const [filter, setFilter] = useState('all')
  const [genre, setGenre] = useState('all')
  const [sort, setSort] = useState('recent')
  const [query, setQuery] = useState('')
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState(() => new Set())

  // Sections that are on this reader's shelf, in the fixed order, with counts.
  const genreChips = useMemo(() => {
    const counts = new Map()
    let unsorted = 0
    for (const b of books) {
      if (!b.genres?.length) unsorted += 1
      for (const g of b.genres || []) counts.set(g, (counts.get(g) || 0) + 1)
    }
    const chips = GENRES.filter((g) => counts.has(g)).map((g) => ({ id: g, label: g, count: counts.get(g) }))
    if (chips.length && unsorted) chips.push({ id: UNSORTED, label: 'Unsorted', count: unsorted })
    return chips
  }, [books])
  // A section can empty out (book removed or re-sorted): fall back to all.
  const activeGenre = genre === 'all' || genreChips.some((c) => c.id === genre) ? genre : 'all'

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return books
      .filter((b) => {
        if (filter === 'missing') return !hasFile(b)
        return filter === 'all' || b.status === filter
      })
      .filter((b) => {
        if (activeGenre === 'all') return true
        if (activeGenre === UNSORTED) return !b.genres?.length
        return (b.genres || []).includes(activeGenre)
      })
      .filter((b) => !q || b.title.toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q))
      .sort(SORTS[sort].fn)
  }, [books, filter, activeGenre, sort, query, hasFile])


  // With "Genre" sort, the grid is split into one titled group per section.
  const groups = useMemo(() => {
    if (sort !== 'genre') return [{ key: 'all', title: null, books: shown }]
    const out = []
    for (const b of shown) {
      const title = b.genres?.[0] || 'Unsorted'
      if (out[out.length - 1]?.title !== title) out.push({ key: title, title, books: [] })
      out[out.length - 1].books.push(b)
    }
    return out
  }, [shown, sort])

  const renderGrid = (list) => (
    <div className="book-grid">
      {list.map((book) => (
        <BookCard
          key={book.id}
          book={book}
          thumb={thumbs[book.id]}
          missing={!hasFile(book)}
          selectable={selecting}
          selected={selected.has(book.id)}
          onToggleSelect={() => toggle(book.id)}
          onOpenDetail={() => onOpenDetail(book.id)}
          onRead={() => onRead(book.id)}
          onRemove={() => removeBooks([book.id])}
        />
      ))}
    </div>
  )

  const toggle = (id) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const endSelect = () => {
    setSelecting(false)
    setSelected(new Set())
  }

  const setStatus = async (statusValue) => {
    await updateBooksStatus([...selected], statusValue)
    endSelect()
    refresh()
  }

  if (status === 'error' && books.length === 0) return <LoadError onRetry={refresh} />

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Shelf</h1>
          <p className="meta">
            {books.length} {books.length === 1 ? 'book' : 'books'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="search-box" style={{ width: 240 }}>
            <Search size={16} aria-hidden />
            <label htmlFor="shelf-search" className="sr-only">Find a book</label>
            <input id="shelf-search" className="input" placeholder="Find a book" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <label htmlFor="shelf-sort" className="sr-only">Sort by</label>
          <select id="shelf-sort" className="select" style={{ width: 'auto', minHeight: 44 }} value={sort} onChange={(e) => setSort(e.target.value)}>
            {Object.entries(SORTS).map(([id, s]) => (
              <option key={id} value={id}>{s.label}</option>
            ))}
          </select>
          {books.length > 0 &&
            (selecting ? (
              <button type="button" className="btn btn-secondary" onClick={endSelect}>Cancel</button>
            ) : (
              <button type="button" className="btn btn-secondary" onClick={() => setSelecting(true)}>Select</button>
            ))}
        </div>
      </div>

      <div className="chip-row" role="group" aria-label="Filter books" style={{ marginBottom: genreChips.length ? 'var(--space-3)' : 'var(--space-6)' }}>
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>

      {genreChips.length > 0 && (
        <div className="chip-row genre-row" role="group" aria-label="Filter by genre" style={{ marginBottom: 'var(--space-6)' }}>
          <button type="button" className="chip" aria-pressed={activeGenre === 'all'} onClick={() => setGenre('all')}>
            All genres
          </button>
          {genreChips.map((g) => (
            <button key={g.id} type="button" className="chip" aria-pressed={activeGenre === g.id} onClick={() => setGenre(activeGenre === g.id ? 'all' : g.id)}>
              {g.label} <span className="chip-count">{g.count}</span>
            </button>
          ))}
        </div>
      )}

      {selecting && (
        <div className="notice" style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap', marginBottom: 'var(--space-5)' }}>
          <strong style={{ marginRight: 'auto' }}>{selected.size} selected</strong>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!selected.size} onClick={() => setStatus('Read')}>Mark finished</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={!selected.size} onClick={() => setStatus('Paused')}>Set aside</button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={!selected.size}
            onClick={() => {
              removeBooks([...selected])
              endSelect()
            }}
          >
            Remove
          </button>
        </div>
      )}

      {status === 'loading' ? (
        <ShelfSkeleton />
      ) : books.length === 0 ? (
        <div className="notice" style={{ textAlign: 'center', padding: 'var(--space-8)' }}>
          <p style={{ marginBottom: 12 }}>Your shelf is empty.</p>
          <button type="button" className="btn btn-primary" onClick={onAdd}>Add PDFs</button>
        </div>
      ) : shown.length === 0 ? (
        <p className="meta" style={{ textAlign: 'center', padding: 'var(--space-8)' }}>No books match.</p>
      ) : (
        groups.map((g) =>
          g.title ? (
            <section key={g.key} className="genre-group" aria-label={g.title}>
              <h2 className="section-title genre-group-title">
                {g.title} <span className="caption">{g.books.length}</span>
              </h2>
              {renderGrid(g.books)}
            </section>
          ) : (
            <React.Fragment key={g.key}>{renderGrid(g.books)}</React.Fragment>
          )
        )
      )}
    </div>
  )
}
