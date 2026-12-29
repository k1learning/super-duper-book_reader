'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Star, X } from 'lucide-react'
import { placeAt } from './useMarks'

// Every Book and chapter start, to jump to, star as important, or remove.
// Books without any (scans) can be marked by hand from the page being read.
export default function ReaderContents({ page, numPages, contents, onGoToPage, onClose }) {
  const { marks, searching, scanned, hasText, addMark, removeMark, toggleStar, restoreMarks } = contents
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState('chapter')
  const [onlyStarred, setOnlyStarred] = useState(false)
  const currentRef = useRef(null)
  const { book, chapter } = placeAt(marks, page)
  const currentKey = (chapter || book)?.key
  const anyStarred = marks.some((m) => m.starred)
  const shown = onlyStarred && anyStarred ? marks.filter((m) => m.starred) : marks

  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'center' })
  }, [])

  const add = (e) => {
    e.preventDefault()
    addMark({ kind, page, title: title.trim().slice(0, 200) || (kind === 'book' ? 'New book' : 'Chapter') })
    setTitle('')
  }

  return (
    <>
      <div className="reader-contents-backdrop" onClick={onClose} aria-hidden />
      <aside
        className="reader-contents"
        aria-label="Contents"
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.stopPropagation()
          onClose()
        }}
      >
        <div className="reader-notes-head">
          <strong>Contents</strong>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close contents">
            <X size={18} />
          </button>
        </div>
        <div className="reader-contents-list">
          {anyStarred && (
            <button type="button" className="chip" aria-pressed={onlyStarred} onClick={() => setOnlyStarred(!onlyStarred)}>
              Important only
            </button>
          )}
          {searching && (
            <p className="meta" role="status">
              Looking for chapters{scanned ? `… page ${scanned} of ${numPages}` : '…'}
            </p>
          )}
          {!searching && marks.length === 0 && (
            <p className="meta">
              {hasText
                ? 'No chapter headings found in this book.'
                : 'This book is a scan without readable text, so its chapters can’t be found automatically.'}{' '}
              Go to a page where a chapter starts and mark it below.
            </p>
          )}
          <ul className="contents-list">
            {shown.map((m) => (
              <li key={m.key} ref={m.key === currentKey ? currentRef : null} className={`contents-row ${m.kind}${m.key === currentKey ? ' current' : ''}`}>
                <button
                  type="button"
                  className={`icon-btn contents-star${m.starred ? ' on' : ''}`}
                  aria-pressed={m.starred}
                  aria-label={`Important: ${m.title}`}
                  title={m.starred ? 'Marked as important' : 'Mark as important'}
                  onClick={() => toggleStar(m)}
                >
                  <Star size={16} fill={m.starred ? 'currentColor' : 'none'} />
                </button>
                <button type="button" className="contents-open" aria-current={m.key === currentKey ? 'true' : undefined} onClick={() => onGoToPage(m.page)}>
                  <span>{m.title}</span>
                  <span className="caption">{m.page}</span>
                </button>
                <button type="button" className="icon-btn" aria-label={`Remove mark: ${m.title}`} title="Remove this mark" onClick={() => removeMark(m)}>
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
          {restoreMarks && (
            <button type="button" className="link-btn" onClick={restoreMarks}>
              Bring back removed marks
            </button>
          )}
        </div>
        <form className="reader-contents-add" onSubmit={add}>
          <label htmlFor="mark-title">Mark page {page}</label>
          <input id="mark-title" className="input" placeholder="Name (optional)" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          <div style={{ display: 'flex', gap: 8 }}>
            <label htmlFor="mark-kind" className="sr-only">What starts here</label>
            <select id="mark-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="chapter">Chapter starts</option>
              <option value="book">New book or part</option>
            </select>
            <button type="submit" className="btn btn-primary">Mark</button>
          </div>
          <span className="caption">Your marks and stars are kept on this device.</span>
        </form>
      </aside>
    </>
  )
}
