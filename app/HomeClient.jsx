'use client'

import './polyfill'
import React, { useCallback, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { ensureCacheBelongsTo, getLocalDisplayName, saveDisplayName, signOut } from './lib/db'
import NameStep from './components/NameStep'
import AppShell from './components/AppShell'
import HomeView from './components/Home'
import Shelf from './components/Shelf'
import NotesPage from './components/NotesPage'
import BookDetailView from './components/BookDetailView'
import SettingsDialog from './components/SettingsDialog'
import { AddPdfsDialog, ImportProvider } from './components/AddPdfs'
import { LibraryProvider } from './components/LibraryContext'
import { ToastProvider } from './components/Toast'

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

function App({ user, onRename }) {
  const router = useRouter()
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

  const closeAdd = useCallback(() => setAdding(false), [])

  const navigate = (view) => {
    if (TOP_LEVEL.includes(view) && route.view !== view) push({ view })
  }
  const openDetail = (bookId) => push({ view: 'detail', bookId })
  const read = (bookId, page) => push({ view: 'reader', bookId, page: page || null })

  const shellView = route.view === 'reader' ? 'shelf' : route.view

  return (
    <ImportProvider onOpenBook={(id) => read(id)} onShowShelf={() => navigate('shelf')}>
      <AppShell
        view={shellView}
        onNavigate={navigate}
        onAdd={() => setAdding(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onSignOut={() => handleSignOut()}
        user={user}
      >
        {route.view === 'home' && <HomeView name={user?.name} onRead={read} onOpenDetail={openDetail} onNavigate={navigate} />}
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
      {adding && <AddPdfsDialog onClose={closeAdd} />}
      {settingsOpen && <SettingsDialog user={user} onRename={onRename} onClose={() => setSettingsOpen(false)} onSignOut={handleSignOut} />}
    </ImportProvider>
  )
}

export default function HomeClient({ user: initialUser = null }) {
  const [user, setUser] = useState(initialUser)

  // A name saved on this device that the server doesn't have yet (offline,
  // flaky network): use it, and send it again in the background.
  useEffect(() => {
    if (!initialUser) return
    const local = getLocalDisplayName(initialUser.id)
    if (!local?.pending) return
    setUser((u) => ({ ...u, name: local.name, nameAsked: true }))
    saveDisplayName(initialUser.id, local.name).catch(() => {})
  }, [initialUser])

  const rename = useCallback(async (name) => {
    setUser((u) => ({ ...u, name, nameAsked: true }))
    try {
      await saveDisplayName(initialUser?.id, name)
      return true
    } catch (err) {
      console.warn('[Bookwise] Could not save name:', err?.message || err)
      return false
    }
  }, [initialUser?.id])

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
  if (user && !user.nameAsked) return <NameStep suggested={user.suggestedName} onSave={rename} />

  return (
    <ToastProvider>
      <LibraryProvider>
        <App user={user} onRename={rename} />
      </LibraryProvider>
    </ToastProvider>
  )
}
