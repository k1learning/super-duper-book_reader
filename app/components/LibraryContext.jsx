'use client'

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { classifyBooks, deleteBooks, deleteNote as dbDeleteNote, getBooks, getLocalFileIndex, getRecentSessions } from '../lib/db'
import { getAllThumbs } from '../lib/cache'
import { useToast } from './Toast'

const LibraryContext = createContext(null)

// One place that loads the shelf, recent sessions and what's on this device,
// so Home, Shelf, Notes and the book page all agree.
export function LibraryProvider({ children }) {
  const toast = useToast()
  const [books, setBooks] = useState([])
  const [sessions, setSessions] = useState([])
  const [localFiles, setLocalFiles] = useState({})
  const [thumbs, setThumbs] = useState({})
  const [status, setStatus] = useState('loading') // loading | ready | error
  const [hidden, setHidden] = useState(() => new Set())
  const [hiddenNotes, setHiddenNotes] = useState(() => new Set())

  const refresh = useCallback(async () => {
    try {
      const [b, s, f, t] = await Promise.all([
        getBooks(),
        getRecentSessions().catch(() => []),
        getLocalFileIndex(),
        getAllThumbs(),
      ])
      setBooks(b)
      setSessions(s)
      setLocalFiles(f)
      setThumbs(t)
      setStatus('ready')
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Could not load the shelf', err)
      setStatus((prev) => (prev === 'ready' ? 'ready' : 'error'))
    }
  }, [])

  // Sort books that have never been sorted into shelf sections (new books,
  // and books added before sections existed). Each book is tried once per
  // visit; the server skips any the reader sorted by hand.
  const triedGenres = useRef(new Set())
  useEffect(() => {
    if (status !== 'ready') return
    const todo = books.filter((b) => !b.genreSource && !triedGenres.current.has(b.id)).map((b) => b.id)
    if (todo.length === 0) return
    todo.forEach((id) => triedGenres.current.add(id))
    ;(async () => {
      let changed = 0
      for (let i = 0; i < todo.length; i += 8) changed += await classifyBooks(todo.slice(i, i + 8))
      if (changed > 0) refresh()
    })()
  }, [books, status, refresh])

  useEffect(() => {
    refresh()
    const onFocus = () => document.visibilityState === 'visible' && refresh()
    document.addEventListener('visibilitychange', onFocus)
    return () => document.removeEventListener('visibilitychange', onFocus)
  }, [refresh])

  // Delete with Undo: the book disappears at once, and is only really
  // deleted when the toast closes without Undo.
  const removeBooks = useCallback(
    (ids, label) => {
      setHidden((h) => new Set([...h, ...ids]))
      const unhide = () =>
        setHidden((h) => {
          const next = new Set(h)
          ids.forEach((id) => next.delete(id))
          return next
        })
      toast(label || (ids.length === 1 ? 'Book removed' : `${ids.length} books removed`), {
        actionLabel: 'Undo',
        onAction: unhide,
        onExpire: async () => {
          await deleteBooks(ids)
          await refresh()
          unhide()
        },
      })
    },
    [toast, refresh]
  )

  const removeNote = useCallback(
    (bookId, noteId) => {
      setHiddenNotes((h) => new Set([...h, noteId]))
      const unhide = () =>
        setHiddenNotes((h) => {
          const next = new Set(h)
          next.delete(noteId)
          return next
        })
      toast('Note deleted', {
        actionLabel: 'Undo',
        onAction: unhide,
        onExpire: async () => {
          await dbDeleteNote(bookId, noteId)
          await refresh()
          unhide()
        },
      })
    },
    [toast, refresh]
  )

  const visibleBooks = useMemo(
    () =>
      books
        .filter((b) => !hidden.has(b.id))
        .map((b) =>
          hiddenNotes.size ? { ...b, notes: (b.notes || []).filter((n) => !hiddenNotes.has(n.id)) } : b
        ),
    [books, hidden, hiddenNotes]
  )

  const value = useMemo(
    () => ({
      books: visibleBooks,
      sessions,
      localFiles,
      thumbs,
      status,
      refresh,
      removeBooks,
      removeNote,
      hasFile: (book) => Boolean(localFiles[book.id]) || Boolean(book.hasCloudCopy),
    }),
    [visibleBooks, sessions, localFiles, thumbs, status, refresh, removeBooks, removeNote]
  )

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>
}

export function useLibrary() {
  return useContext(LibraryContext)
}
