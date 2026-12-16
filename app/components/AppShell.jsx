'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Home, Library, LogOut, NotebookPen, Plus, Settings, Zap } from 'lucide-react'
import { isBold, toggleBold } from '../lib/theme'
import { getPendingMutationCount, startSyncListener } from '../lib/db'
import { useLibrary } from './LibraryContext'
import { LogoMark, Wordmark } from './Brand'

const NAV = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'shelf', label: 'Shelf', icon: Library },
  { id: 'notes', label: 'Notes', icon: NotebookPen },
]

function AccountMenu({ user, onOpenSettings, onSignOut }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const shownName = user?.name || user?.accountName || ''
  const initial = (shownName || user?.email || '?').charAt(0).toUpperCase()

  useEffect(() => {
    if (!open) return
    const onDoc = (e) => !ref.current?.contains(e.target) && setOpen(false)
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="account" ref={ref}>
      <button
        type="button"
        className="account-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account: ${shownName || user?.email || ''}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="avatar">
          {user?.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" />
          ) : (
            initial
          )}
        </span>
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="menu-label">
            {shownName && <strong style={{ display: 'block', color: 'var(--color-text)' }}>{shownName}</strong>}
            {user?.email}
          </div>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setOpen(false)
              onOpenSettings()
            }}
          >
            <Settings size={16} aria-hidden /> Settings
          </button>
          <button type="button" role="menuitem" className="menu-item" onClick={onSignOut}>
            <LogOut size={16} aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}

// A visible one-tap switch to the bold (neobrutalism) theme and back.
function BoldToggle() {
  const [bold, setBold] = useState(false)
  useEffect(() => {
    setBold(isBold())
    const sync = () => setBold(isBold())
    window.addEventListener('bookwise-theme', sync)
    return () => window.removeEventListener('bookwise-theme', sync)
  }, [])
  return (
    <button
      type="button"
      className={`bold-toggle${bold ? ' on' : ''}`}
      aria-pressed={bold}
      title={bold ? 'Back to your usual theme' : 'Switch to bold, bright colours'}
      onClick={() => setBold(toggleBold())}
    >
      <Zap size={16} aria-hidden />
      <span className="bold-label">Bold</span>
    </button>
  )
}

export default function AppShell({ view, onNavigate, onAdd, onOpenSettings, onSignOut, user, children }) {
  const { refresh } = useLibrary()
  const [online, setOnline] = useState(true)
  const [pending, setPending] = useState(0)

  useEffect(() => {
    setOnline(navigator.onLine)
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    startSyncListener(async (result) => {
      setPending(await getPendingMutationCount())
      if (result?.processed) refresh()
    })
    const t = setInterval(async () => setPending(await getPendingMutationCount()), 15000)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
      clearInterval(t)
    }
  }, [refresh])

  const active = ['detail'].includes(view) ? 'shelf' : view

  return (
    <div className="app">
      <aside className="sidebar" aria-label="Main">
        <LogoMark />
        <span className="caption" style={{ fontWeight: 700, color: 'var(--color-text)', marginBottom: 'var(--space-4)' }}>
          Bookwise
        </span>
        <nav>
          {NAV.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className="nav-item"
              aria-current={active === id ? 'page' : undefined}
              onClick={() => onNavigate(id)}
            >
              <Icon size={22} aria-hidden />
              {label}
            </button>
          ))}
        </nav>
        <button type="button" className="nav-item" onClick={onOpenSettings}>
          <Settings size={22} aria-hidden />
          Settings
        </button>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <Wordmark />
          <div className="topbar-spacer" />
          <BoldToggle />
          <button type="button" className="btn btn-primary" onClick={onAdd} aria-label="Add PDFs">
            <Plus size={18} aria-hidden />
            <span className="add-label">Add PDFs</span>
          </button>
          <AccountMenu user={user} onOpenSettings={onOpenSettings} onSignOut={onSignOut} />
        </header>
        {!online && (
          <div className="offline-banner" role="status">
            Offline. Your notes and progress are saved on this device and will sync later.
          </div>
        )}
        {online && pending > 0 && (
          <div className="offline-banner" role="status" style={{ background: 'var(--color-surface-muted)', color: 'var(--color-text-light)', borderColor: 'var(--color-border)' }}>
            Syncing your latest changes…
          </div>
        )}
        <main className="main-scroll" id="main">
          {children}
        </main>
      </div>

      <nav className="tabbar" aria-label="Main">
        {NAV.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className="nav-item"
            aria-current={active === id ? 'page' : undefined}
            onClick={() => onNavigate(id)}
          >
            <Icon size={22} aria-hidden />
            {label}
          </button>
        ))}
      </nav>
    </div>
  )
}
