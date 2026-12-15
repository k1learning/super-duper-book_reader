'use client'

import React, { useMemo } from 'react'
import { BookOpen, ShieldCheck, Sunrise } from 'lucide-react'
import BookCard from './BookCard'
import BookCover from './BookCover'
import { AddList, DropZone, useAddPdfs } from './AddPdfs'
import { useLibrary } from './LibraryContext'
import { formatMinutes, isComeback, lastReadAt, lastReadBook, progressPercent, summarizeWeek } from '../lib/reading'

export function ShelfSkeleton({ count = 6 }) {
  return (
    <div className="book-grid" aria-busy="true" aria-label="Loading your shelf">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="book-card">
          <div className="skeleton" style={{ aspectRatio: '2 / 3' }} />
          <div className="skeleton" style={{ height: 14, width: '80%' }} />
          <div className="skeleton" style={{ height: 12, width: '50%' }} />
        </div>
      ))}
    </div>
  )
}

export function LoadError({ onRetry }) {
  return (
    <div className="page">
      <div className="notice notice-error" role="alert" style={{ maxWidth: 520, margin: '40px auto', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
        <strong>We couldn&apos;t load your shelf.</strong>
        <span>Check your connection and try again.</span>
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Try again
        </button>
      </div>
    </div>
  )
}

// First run: what Bookwise is, a drop zone, and a sample book, so a new
// reader can be on a page within a minute.
function Welcome({ onRead }) {
  const { refresh } = useLibrary()
  const { items, busy, addFiles, addSample } = useAddPdfs({
    onDone: async (results) => {
      await refresh()
      const first = results.find((r) => r.status === 'added') || results[0]
      if (first) onRead(first.book.id)
    },
  })
  return (
    <div className="page">
      <div className="welcome">
        <div>
          <h1>Welcome to Bookwise</h1>
          <p className="meta" style={{ fontSize: '1rem', marginTop: 8 }}>
            A calm, private home for the PDFs you already have. Read, take notes on any page, and pick up where you left off.
          </p>
        </div>
        <DropZone onFiles={addFiles} busy={busy}>
          <button type="button" className="btn btn-ghost" onClick={addSample} disabled={busy}>
            Try a sample book
          </button>
        </DropZone>
        <AddList items={items} />
        <ul className="promise-list">
          <li className="card">
            <ShieldCheck size={20} color="var(--color-action)" aria-hidden />
            <strong>Your files stay with you</strong>
            <span className="meta">PDFs are kept on this device, never uploaded. Your notes and progress sync to your account.</span>
          </li>
          <li className="card">
            <BookOpen size={20} color="var(--color-action)" aria-hidden />
            <strong>Notes on the page</strong>
            <span className="meta">Write a note while you read. Find it later by searching across every book.</span>
          </li>
          <li className="card">
            <Sunrise size={20} color="var(--color-action)" aria-hidden />
            <strong>Missing a day is fine</strong>
            <span className="meta">No streaks, no scores. Come back whenever you like and carry on.</span>
          </li>
        </ul>
      </div>
    </div>
  )
}

// The hero: the last book you opened, with a gentle welcome back after a gap.
function ResumeCard({ book, thumb, comeback, onRead, onOpenDetail }) {
  const pct = progressPercent(book)
  const started = book.currentPage > 1 || book.status === 'In Progress'
  const where = started ? `page ${book.currentPage}` : 'the first page'
  return (
    <section className={`card resume-card${comeback ? ' comeback' : ''}`} aria-label="Pick up where you left off">
      <button type="button" className="book-card-open" style={{ width: 'auto' }} onClick={onOpenDetail} aria-label={`${book.title}, open book page`}>
        <BookCover book={book} thumb={thumb} />
      </button>
      <div className="resume-body">
        {comeback ? (
          <>
            <span className="resume-eyebrow">Welcome back</span>
            <h2 className="resume-headline">
              Good to see you. Pick up on {where} of <em>{book.title}</em>?
            </h2>
          </>
        ) : (
          <>
            <span className="resume-eyebrow">{started ? 'Continue reading' : 'Up next'}</span>
            <h2 className="resume-headline">{book.title}</h2>
            {book.author && <span className="meta">{book.author}</span>}
          </>
        )}
        {book.totalPages > 0 && started && (
          <div style={{ maxWidth: 320 }}>
            <div className="caption" style={{ marginBottom: 4 }}>
              Page {book.currentPage} of {book.totalPages} · {pct}%
            </div>
            <div className="progress-bar" aria-hidden>
              <div style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}
        <div style={{ marginTop: 'auto', paddingTop: 'var(--space-2)' }}>
          <button type="button" className="btn btn-primary btn-lg" onClick={onRead}>
            {started ? `Continue on page ${book.currentPage}` : 'Start reading'}
          </button>
        </div>
      </div>
    </section>
  )
}

// A mirror, not a scoreboard: which days you read, and how much. Days you
// didn't read are simply empty dots; they are never counted or named.
function ThisWeek({ sessions }) {
  const week = useMemo(() => summarizeWeek(sessions), [sessions])
  const any = week.seconds > 0
  return (
    <section className="card week-card" aria-labelledby="this-week">
      <div className="section-head" style={{ marginBottom: 0 }}>
        <h2 id="this-week" className="section-title">This week</h2>
        {week.daysRead > 0 && <span className="caption">{week.daysRead === 1 ? 'Read on 1 day' : `Read on ${week.daysRead} days`}</span>}
      </div>
      <ol className="week-dots" aria-label="Days you read in the last 7 days">
        {week.days.map((d) => (
          <li key={d.date} className={`week-day${d.isToday ? ' today' : ''}`} style={{ listStyle: 'none' }}>
            <span className={`week-dot${d.read ? ' read' : ''}`} aria-hidden />
            <span aria-hidden>{d.label}</span>
            <span className="sr-only">{`${d.fullLabel}${d.read ? ': read' : ''}`}</span>
          </li>
        ))}
      </ol>
      {any ? (
        <div className="week-stats">
          <div className="week-stat">
            <strong>{formatMinutes(week.minutes)}</strong>
            <span>reading</span>
          </div>
          <div className="week-stat">
            <strong>{week.pages}</strong>
            <span>{week.pages === 1 ? 'page read' : 'pages read'}</span>
          </div>
          <div className="week-stat">
            <strong>{week.pagesPerHour ? `${week.pagesPerHour}` : '—'}</strong>
            <span>pages an hour</span>
          </div>
        </div>
      ) : (
        <p className="meta">Your reading this week will show up here. Open a book whenever it suits you.</p>
      )}
    </section>
  )
}

export default function HomeView({ onRead, onOpenDetail, onNavigate }) {
  const { books, sessions, thumbs, status, refresh, removeBooks, hasFile } = useLibrary()

  const resume = useMemo(() => {
    const last = lastReadBook(books, sessions)
    if (last) return last.book
    // Nothing opened yet: suggest the newest book.
    return books.find((b) => b.status !== 'Read') || null
  }, [books, sessions])
  const comeback = useMemo(() => isComeback(lastReadAt(books, sessions)), [books, sessions])

  const recent = useMemo(
    () =>
      [...books]
        .filter((b) => b.id !== resume?.id)
        .sort((a, b) => Math.max(b.lastOpenedAt || 0, b.addedAt || 0) - Math.max(a.lastOpenedAt || 0, a.addedAt || 0))
        .slice(0, 6),
    [books, resume]
  )

  if (status === 'error' && books.length === 0) return <LoadError onRetry={refresh} />
  if (status === 'loading') {
    return (
      <div className="page">
        <div className="home-grid">
          <div className="skeleton" style={{ height: 220, borderRadius: 16 }} />
          <div className="skeleton" style={{ height: 220, borderRadius: 16 }} />
        </div>
        <ShelfSkeleton />
      </div>
    )
  }
  if (books.length === 0) return <Welcome onRead={onRead} />

  return (
    <div className="page">
      <h1 className="sr-only">Home</h1>
      <div className="home-grid">
        {resume ? (
          <ResumeCard
            book={resume}
            thumb={thumbs[resume.id]}
            comeback={comeback}
            onRead={() => onRead(resume.id)}
            onOpenDetail={() => onOpenDetail(resume.id)}
          />
        ) : (
          <section className="card resume-card">
            <div className="resume-body">
              <span className="resume-eyebrow">All caught up</span>
              <h2 className="resume-headline">You&apos;ve finished every book on your shelf.</h2>
              <span className="meta">Add another PDF whenever you&apos;re ready.</span>
            </div>
          </section>
        )}
        <ThisWeek sessions={sessions} />
      </div>

      {recent.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">Recent books</h2>
            <button type="button" className="link-btn" onClick={() => onNavigate('shelf')}>
              See your whole shelf
            </button>
          </div>
          <div className="book-grid">
            {recent.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                thumb={thumbs[book.id]}
                missing={!hasFile(book)}
                onOpenDetail={() => onOpenDetail(book.id)}
                onRead={() => onRead(book.id)}
                onRemove={() => removeBooks([book.id])}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
