'use client'

import React, { useEffect, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import BookCover from './BookCover'
import { progressPercent, statusLabel } from '../lib/reading'

function CardMenu({ items }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div className="book-card-menu" ref={ref}>
      <button type="button" className="icon-btn" aria-label="Book actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <MoreHorizontal size={18} />
      </button>
      {open && (
        <div className="menu" role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={`menu-item${it.danger ? ' danger' : ''}`}
              onClick={() => {
                setOpen(false)
                it.onClick()
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// Cover or title → the book page. "Continue" / "Read" → straight into the
// reader at the saved page.
export default function BookCard({ book, thumb, missing, onOpenDetail, onRead, onRemove, selectable, selected, onToggleSelect }) {
  const pct = progressPercent(book)
  const started = book.status !== 'To Read' && book.currentPage > 1
  return (
    <div className={`book-card${selected ? ' selected' : ''}`}>
      <button type="button" className="book-card-open" onClick={selectable ? onToggleSelect : onOpenDetail} aria-label={`${book.title}${selectable ? (selected ? ', selected' : '') : ', open book page'}`}>
        <BookCover book={book} thumb={thumb} missing={missing} />
      </button>
      {selectable ? (
        <input type="checkbox" className="select-check" checked={selected} onChange={onToggleSelect} aria-label={`Select ${book.title}`} />
      ) : (
        <CardMenu
          items={[
            { label: started ? 'Continue reading' : 'Start reading', onClick: onRead },
            { label: 'Book details', onClick: onOpenDetail },
            { label: 'Remove from shelf', onClick: onRemove, danger: true },
          ]}
        />
      )}
      <div className="book-card-title" title={book.title}>{book.title}</div>
      {book.author && <div className="caption" style={{ marginTop: -6 }}>{book.author}</div>}
      {started && book.totalPages > 0 && (
        <div className="progress-bar" aria-hidden>
          <div style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="book-card-row">
        <span className="caption">
          {book.status === 'Read'
            ? 'Finished'
            : started
              ? `${pct}% · page ${book.currentPage}`
              : book.status === 'Paused'
                ? statusLabel(book.status)
                : book.totalPages
                  ? `${book.totalPages} ${book.totalPages === 1 ? 'page' : 'pages'}`
                  : 'Not started'}
        </span>
        {!selectable && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRead}>
            {started ? 'Continue' : 'Read'}
          </button>
        )}
      </div>
    </div>
  )
}
