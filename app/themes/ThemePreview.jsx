'use client'

import React, { useEffect, useState } from 'react'
import { Home, Library, NotebookPen, Plus, Settings } from 'lucide-react'
import BookCard from '../components/BookCard'
import BookCover from '../components/BookCover'
import { LogoMark, Wordmark } from '../components/Brand'
import { THEMES, getTheme, setTheme } from '../lib/theme'
import { timeGreeting } from '../lib/profile'

const BOOKS = [
  { id: 'q', title: 'The Quiet Hours', author: 'Elena Marsh', currentPage: 84, totalPages: 212, status: 'In Progress' },
  { id: 'a', title: 'Notes on Attention', author: 'R. K. Iyer', currentPage: 14, totalPages: 23, status: 'In Progress' },
  { id: 'r', title: 'A Field Guide to Rivers', author: 'Tomas Lind', currentPage: 1, totalPages: 23, status: 'To Read' },
  { id: 'h', title: 'Small Habits, Long Years', author: 'June Okafor', currentPage: 23, totalPages: 23, status: 'Read' },
  { id: 'l', title: 'The Lighthouse Keeper', author: 'Ada Brennan', currentPage: 1, totalPages: 23, status: 'To Read' },
]
const DAYS = [['T', 0], ['F', 0], ['S', 1], ['S', 1], ['M', 0], ['T', 1], ['W', 1]]
const noop = () => {}

function setLayout(l) {
  document.documentElement.dataset.layout = l
  try {
    localStorage.setItem('bookwise-layout', l)
  } catch {}
}

export default function ThemePreview() {
  const [theme, setT] = useState('classic')
  const [layout, setL] = useState('split')
  const [greeting, setGreeting] = useState('Hello')
  useEffect(() => {
    setT(getTheme())
    setL(document.documentElement.dataset.layout || 'split')
    setGreeting(timeGreeting())
  }, [])
  const q = BOOKS[0]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
      <div className="theme-preview-bar" role="toolbar" aria-label="Preview a theme">
        <strong>Theme preview</strong>
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            className="chip"
            aria-pressed={theme === t.id}
            onClick={() => {
              setTheme(t.id)
              setT(t.id)
            }}
          >
            {t.label}
          </button>
        ))}
        <span className="caption" style={{ marginLeft: 8 }}>Home layout:</span>
        {['split', 'focus'].map((l) => (
          <button key={l} type="button" className="chip" aria-pressed={layout === l} onClick={() => (setLayout(l), setL(l))}>
            {l === 'split' ? 'Side by side' : 'Focus'}
          </button>
        ))}
      </div>
      <div className="app" style={{ height: 'auto', flex: 1, minHeight: 0 }}>
        <aside className="sidebar" aria-label="Main">
          <LogoMark />
          <span className="caption" style={{ fontWeight: 700, color: 'var(--color-text)', marginBottom: 'var(--space-4)' }}>Bookwise</span>
          <nav>
            {[['Home', Home], ['Shelf', Library], ['Notes', NotebookPen]].map(([label, Icon], i) => (
              <button key={label} type="button" className="nav-item" aria-current={i === 0 ? 'page' : undefined}>
                <Icon size={22} aria-hidden />
                {label}
              </button>
            ))}
          </nav>
          <button type="button" className="nav-item">
            <Settings size={22} aria-hidden />
            Settings
          </button>
        </aside>
        <div className="main-col">
          <header className="topbar">
            <Wordmark />
            <div className="topbar-spacer" />
            <button type="button" className="btn btn-primary" aria-label="Add PDFs">
              <Plus size={18} aria-hidden />
              <span className="add-label">Add PDFs</span>
            </button>
            <span className="avatar">M</span>
          </header>
          <main className="main-scroll">
            <div className="page">
              <h1 className="home-greeting">{greeting}, Maya</h1>
              <div className="home-grid">
                <section className="card resume-card">
                  <BookCover book={q} />
                  <div className="resume-body">
                    <span className="resume-eyebrow">Continue reading</span>
                    <h2 className="resume-headline">{q.title}</h2>
                    <div style={{ maxWidth: 320 }}>
                      <div className="caption" style={{ marginBottom: 4 }}>Page 84 of 212 · 40%</div>
                      <div className="progress-bar" aria-hidden>
                        <div style={{ width: '40%' }} />
                      </div>
                    </div>
                    <div style={{ marginTop: 'auto', paddingTop: 'var(--space-2)' }}>
                      <button type="button" className="btn btn-primary btn-lg">Continue on page 84</button>
                    </div>
                  </div>
                </section>
                <section className="card week-card">
                  <div className="section-head" style={{ marginBottom: 0 }}>
                    <h2 className="section-title">This week</h2>
                    <span className="caption">Read on 4 days</span>
                  </div>
                  <ol className="week-dots">
                    {DAYS.map(([d, r], i) => (
                      <li key={i} className={`week-day${i === 6 ? ' today' : ''}`} style={{ listStyle: 'none' }}>
                        <span className={`week-dot${r ? ' read' : ''}`} aria-hidden />
                        <span>{d}</span>
                      </li>
                    ))}
                  </ol>
                  <div className="week-stats">
                    <div className="week-stat"><strong>1 h 30 min</strong><span>reading</span></div>
                    <div className="week-stat"><strong>34</strong><span>pages read</span></div>
                    <div className="week-stat"><strong>23</strong><span>pages an hour</span></div>
                  </div>
                </section>
              </div>
              <section className="section">
                <div className="section-head">
                  <h2 className="section-title">Recent books</h2>
                  <span className="link-btn">See your whole shelf</span>
                </div>
                <div className="book-grid">
                  {BOOKS.slice(1).map((b) => (
                    <BookCard key={b.id} book={b} onOpenDetail={noop} onRead={noop} onRemove={noop} />
                  ))}
                </div>
              </section>
            </div>
          </main>
        </div>
      </div>
    </div>
  )
}
