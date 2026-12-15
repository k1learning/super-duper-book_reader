'use client'

import './polyfill'
import React, { useCallback, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { ensureCacheBelongsTo, signOut } from './lib/db'
import AppShell from './components/AppShell'
import HomeView from './components/Home'
import Shelf from './components/Shelf'
import NotesPage from './components/NotesPage'
import BookDetailView from './components/BookDetailView'
import SettingsDialog from './components/SettingsDialog'
import { AddPdfsDialog } from './components/AddPdfs'
import { LibraryProvider, useLibrary } from './components/LibraryContext'
import { ToastProvider, useToast } from './components/Toast'

// PDF.js is only downloaded when a book is opened, so Home loads fast.
const ReaderView = dynamic(() => import('./components/Reader/ReaderView'), {
  ssr: false,
  loading: () => (
    <div className="reader">
      <div className="reader-center">Opening…</div>
    </div>
  ),
})

const TOP_LEVEL = ['home', 'shelf', 'notes']

// Views live in browser history, so the phone's back button and the
// reader's back arrow return to wherever you came from.
function useViewHistory() {
  const [route, setRoute] = useState({ view: 'home' })

  useEffect(() => {
    const initial = window.history.state?.bookwise
    if (initial) setRoute(initial)
    else window.history.replaceState({ ...window.history.state, bookwise: { view: 'home' } }, '')
    const onPop = (e) => setRoute(e.state?.bookwise || { view: 'home' })
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const push = useCallback((next) => {
    window.history.pushState({ bookwise: next }, '')
    setRoute(next)
  }, [])

  const back = useCallback(() => {
    if (window.history.state?.bookwise && window.history.length > 1) window.history.back()
    else setRoute({ view: 'home' })
  }, [])

  return { route, push, back, replace: setRoute }
}

function App({ user }) {
  const router = useRouter()
  const toast = useToast()
  const { refresh } = useLibrary()
  const { route, push, back } = useViewHistory()
  const [adding, setAdding] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const handleSignOut = async ({ removeLocalData = false } = {}) => {
    try {
      await signOut({ removeLocalData })
    } finally {
      router.replace('/login')
      router.refresh()
    }
  }

  const navigate = (view) => {
    if (TOP_LEVEL.includes(view) && route.view !== view) push({ view })
  }
  const openDetail = (bookId) => push({ view: 'detail', bookId })
  const read = (bookId, page) => push({ view: 'reader', bookId, page: page || null })

  const onAdded = async (results) => {
    await refresh()
    const added = results.filter((r) => r.status === 'added').length
    const reconnected = results.filter((r) => r.status === 'reconnected').length
    const parts = []
    if (added) parts.push(`${added} ${added === 1 ? 'book' : 'books'} added`)
    if (reconnected) parts.push(`${reconnected} reconnected to your notes`)
    if (parts.length) toast(parts.join(', '))
  }

  const shellView = route.view === 'reader' ? 'shelf' : route.view

  return (
    <>
      <AppShell
        view={shellView}
        onNavigate={navigate}
        onAdd={() => setAdding(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onSignOut={() => handleSignOut()}
        user={user}
      >
        {route.view === 'home' && <HomeView onRead={read} onOpenDetail={openDetail} onNavigate={navigate} />}
        {route.view === 'shelf' && <Shelf onRead={read} onOpenDetail={openDetail} onAdd={() => setAdding(true)} />}
        {route.view === 'notes' && <NotesPage onReadAt={(bookId, page) => read(bookId, page)} />}
        {route.view === 'detail' && (
          <BookDetailView
            bookId={route.bookId}
            onBack={back}
            onRead={() => read(route.bookId)}
            onReadAt={(page) => read(route.bookId, page)}
          />
        )}
      </AppShell>
      {route.view === 'reader' && (
        <ReaderView key={`${route.bookId}:${route.page || ''}`} bookId={route.bookId} initialPage={route.page} onClose={back} />
      )}
      {adding && <AddPdfsDialog onClose={() => setAdding(false)} onAdded={onAdded} />}
      {settingsOpen && <SettingsDialog user={user} onClose={() => setSettingsOpen(false)} onSignOut={handleSignOut} />}
    </>
  )
}

export default function HomeClient({ user = null }) {
  // Don't show anything until the on-device data is confirmed to belong to
  // this account (it may hold another account's data on a shared browser).
  const [cacheReady, setCacheReady] = useState(!user)

  useEffect(() => {
    if (!user?.id) return undefined
    let cancelled = false
    ensureCacheBelongsTo(user.id)
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCacheReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [user?.id])

  if (!cacheReady) return null

  return (
    <ToastProvider>
      <LibraryProvider>
        <App user={user} />
      </LibraryProvider>
    </ToastProvider>
  )
}
