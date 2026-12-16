'use client'

// Offline-aware data layer. Components import from here, never from
// `app/actions/*` directly.
//
// Storage model (see hypothesis-and-vision.md): the reader's PDFs stay on
// their device. Book details, progress, notes and reading sessions sync to
// their account. Reads try the server and fall back to the on-device cache;
// writes update the cache first and queue a replay if the network call fails.

import {
  addBook as serverAddBook,
  deleteAllMyData as serverDeleteAllMyData,
  deleteBooks as serverDeleteBooks,
  getBook as serverGetBook,
  getBooks as serverGetBooks,
  markBookOpened as serverMarkBookOpened,
  setBookFingerprint as serverSetBookFingerprint,
  updateBookDetails as serverUpdateBookDetails,
  updateBookProgress as serverUpdateBookProgress,
  updateBookTotalPages as serverUpdateBookTotalPages,
  updateBooksStatus as serverUpdateBooksStatus,
} from '../actions/books'
import { classifyBooks as serverClassifyBooks } from '../actions/genres'
import { addNote as serverAddNote, deleteNote as serverDeleteNote, updateNote as serverUpdateNote } from '../actions/notes'
import { getSessions as serverGetSessions, saveSession as serverSaveSession } from '../actions/sessions'
import {
  cacheBook,
  cacheBooks,
  cacheSession,
  cacheSessions,
  clearAllCache,
  enqueueMutation,
  getCachedBook,
  getCachedBooks,
  getCachedSessions,
  getLocalFile,
  getMeta,
  getQueuedMutations,
  isOnline,
  listLocalFiles,
  patchCachedBook,
  putLocalFile,
  putThumb,
  removeCachedBooks,
  removeLocalFile,
  removeMutation,
  setMeta,
} from './cache'
import {
  MAX_FILE_BYTES,
  fingerprintFile,
  formatBytes,
  inspectPdf,
  looksLikePdf,
  requestPersistentStorage,
  titleFromFileName,
} from './localFiles'
import { getBrowserClient } from './supabase-ssr/browser'
import { v4 as uuidv4 } from 'uuid'

// ─── Books ──────────────────────────────────────────────────────────────────

// Books the server knows about are the truth, but a book added offline
// (still queued) must not disappear from the shelf on the next refresh.
async function mergeWithPendingAdds(fresh) {
  const queue = await getQueuedMutations()
  const pendingIds = new Set(queue.filter((m) => m.kind === 'addBook').map((m) => m.args.id))
  if (pendingIds.size === 0) return fresh
  const cached = await getCachedBooks()
  const freshIds = new Set(fresh.map((b) => b.id))
  return [...cached.filter((b) => pendingIds.has(b.id) && !freshIds.has(b.id)), ...fresh]
}

export async function getBooks() {
  if (isOnline()) {
    try {
      const fresh = await mergeWithPendingAdds(await serverGetBooks())
      await cacheBooks(fresh)
      await setMeta('lastSync:books', Date.now())
      return fresh
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('getBooks: serving from this device', err?.message || err)
      const cached = await getCachedBooks()
      // Nothing cached and the server failed: let the screen offer a retry.
      if (cached.length === 0 && !(await getMeta('lastSync:books'))) throw err
      return cached
    }
  }
  return getCachedBooks()
}

export async function getBook(id) {
  if (!id) return null
  if (isOnline()) {
    try {
      const fresh = await serverGetBook(id)
      if (fresh) {
        await cacheBook(fresh)
        return fresh
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('getBook: serving from this device', err?.message || err)
    }
  }
  return getCachedBook(id)
}

// { [bookId]: { size, name } } for every book whose PDF is on this device.
export async function getLocalFileIndex() {
  return listLocalFiles()
}

// ─── Adding PDFs (they stay on this device) ────────────────────────────────

const INSPECT_TIMEOUT_MS = 30 * 1000

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms)),
  ])
}

// Result: { status: 'added' | 'reconnected' | 'duplicate', book }
// Throws an Error with a reader-friendly message on a bad file.
export async function addPdfFile(file) {
  if (!(file instanceof Blob) || file.size === 0) throw new Error('This file is empty.')
  if (!/\.pdf$/i.test(file.name || '') && file.type && file.type !== 'application/pdf') {
    throw new Error('Only PDF files can be added.')
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`This file is ${formatBytes(file.size)}, too big to keep in the browser.`)
  }
  if (!(await looksLikePdf(file))) throw new Error("This doesn't look like a PDF, or it's damaged.")

  const fingerprint = await fingerprintFile(file)

  // Already on the shelf (known on this device)?
  const known = (await getCachedBooks()).find((b) => b.fingerprint === fingerprint)
  if (known) {
    const local = await getLocalFile(known.id)
    if (local) return { status: 'duplicate', book: known }
    await putLocalFile(known.id, file, { fingerprint })
    return { status: 'reconnected', book: known }
  }

  // Title, author, page count and cover are nice to have. If PDF.js can't
  // read them (an unusual file, an old browser, a slow machine), the book is
  // still added with its file name as the title; the reader works out the
  // page count when it's opened. A file is only rejected above, when it
  // isn't a PDF at all.
  let info = { pages: 0, title: null, author: null, thumb: null }
  try {
    info = await withTimeout(inspectPdf(file), INSPECT_TIMEOUT_MS)
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`[Bookwise] Couldn't read details of "${file.name}"; adding it anyway.`, err)
  }

  const draft = {
    id: uuidv4(),
    title: info.title || titleFromFileName(file.name),
    author: info.author || '',
    fingerprint,
    fileName: file.name || '',
    fileSize: file.size,
    totalPages: info.pages || 0,
  }

  let book = null
  let status = 'added'
  try {
    if (!isOnline()) throw new Error('offline')
    book = await serverAddBook(draft)
    if (book?.duplicate) status = 'reconnected' // added on another device earlier
  } catch {
    await enqueueMutation({ kind: 'addBook', args: draft })
    book = {
      id: draft.id,
      title: draft.title,
      author: draft.author,
      coverUrl: '',
      fileUrl: '',
      totalPages: draft.totalPages,
      currentPage: 1,
      status: 'To Read',
      notes: [],
      fingerprint,
      fileName: draft.fileName,
      fileSize: draft.fileSize,
      hasCloudCopy: false,
      addedAt: Date.now(),
      lastOpenedAt: null,
    }
  }
  const { duplicate, ...clean } = book
  await cacheBook(clean)
  await putLocalFile(clean.id, file, { fingerprint })
  if (info.thumb) await putThumb(clean.id, info.thumb)
  requestPersistentStorage()
  return { status, book: clean }
}

// Re-adding a file for a book whose PDF isn't on this device.
// Result: { ok: true } or { ok: false, reason: 'different' } when the file
// doesn't match (another edition, or the wrong file); pass force to accept.
export async function reconnectFile(book, file, { force = false } = {}) {
  if (!(await looksLikePdf(file))) throw new Error("This doesn't look like a PDF, or it's damaged.")
  const fingerprint = await fingerprintFile(file)
  if (book.fingerprint && book.fingerprint !== fingerprint && !force) {
    return { ok: false, reason: 'different' }
  }
  await putLocalFile(book.id, file, { fingerprint })
  if (book.fingerprint !== fingerprint) {
    await patchCachedBook(book.id, { fingerprint, fileName: file.name, fileSize: file.size })
    queueOrRun('setBookFingerprint', { id: book.id, fingerprint, fileName: file.name, fileSize: file.size })
  }
  try {
    const info = await inspectPdf(file)
    if (info.thumb) await putThumb(book.id, info.thumb)
  } catch {
    // The reader will show its own error if the file can't be opened.
  }
  return { ok: true }
}

// The PDF for a book, from this device. Books added before Bookwise went
// local-first still have a copy in Storage: fetch it once and keep it here.
export async function getBookFile(book) {
  const local = await getLocalFile(book.id)
  if (local?.blob) return { blob: local.blob, source: 'device' }
  if (!book.fileUrl || !isOnline()) return null
  try {
    const res = await fetch(book.fileUrl)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    const fingerprint = await fingerprintFile(blob)
    await putLocalFile(book.id, blob, { fingerprint, name: book.fileName || `${book.title}.pdf` })
    if (!book.fingerprint) {
      await patchCachedBook(book.id, { fingerprint, fileSize: blob.size })
      queueOrRun('setBookFingerprint', { id: book.id, fingerprint, fileName: book.fileName || '', fileSize: blob.size })
    }
    return { blob, source: 'cloud' }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('getBookFile: legacy download failed', err?.message || err)
    return null
  }
}

export async function removeLocalCopy(bookId) {
  await removeLocalFile(bookId)
}

// ─── Session hygiene ───────────────────────────────────────────────────────

// The on-device data must never show one person's library to another person
// who signs in on the same browser.
export async function ensureCacheBelongsTo(userId) {
  if (!userId) return
  const owner = await getMeta('cacheOwner')
  if (owner && owner !== userId) await clearAllCache()
  if (owner !== userId) await setMeta('cacheOwner', userId)
}

// Signing out keeps the reader's PDFs on this device (so signing back in
// doesn't mean adding every book again) unless they ask to remove them.
export async function signOut({ removeLocalData = false } = {}) {
  try {
    await flushQueue()
  } catch {
    // ignore
  }
  await getBrowserClient().auth.signOut()
  if (removeLocalData) {
    await clearAllCache()
    forgetLocalDisplayName()
  }
}

export async function deleteAllMyData() {
  await serverDeleteAllMyData()
  await clearAllCache()
  forgetLocalDisplayName()
}

// ─── Mutations: optimistic + queue on failure ──────────────────────────────

const dispatchers = {
  addBook: (args) => serverAddBook(args),
  deleteBooks: ({ ids }) => serverDeleteBooks(ids),
  markBookOpened: ({ id }) => serverMarkBookOpened(id),
  setBookFingerprint: ({ id, ...rest }) => serverSetBookFingerprint(id, rest),
  updateBookDetails: ({ id, updates }) => serverUpdateBookDetails(id, updates),
  updateBookProgress: ({ id, page }) => serverUpdateBookProgress(id, page),
  updateBookTotalPages: ({ id, total }) => serverUpdateBookTotalPages(id, total),
  updateBooksStatus: ({ ids, status }) => serverUpdateBooksStatus(ids, status),
  addNote: ({ bookId, page, content, id }) => serverAddNote(bookId, page, content, id),
  updateNote: ({ bookId, noteId, content }) => serverUpdateNote(bookId, noteId, content),
  deleteNote: ({ bookId, noteId }) => serverDeleteNote(bookId, noteId),
  saveSession: ({ session }) => serverSaveSession(session),
}

async function queueOrRun(kind, args) {
  try {
    if (!isOnline()) throw new Error('offline')
    // Anything already queued must reach the server first (e.g. the book
    // a note belongs to may itself still be queued).
    if ((await getQueuedMutations()).length > 0) throw new Error('queue not empty')
    return await dispatchers[kind](args)
  } catch {
    await enqueueMutation({ kind, args })
    return null
  }
}

export async function deleteBooks(ids) {
  await removeCachedBooks(ids)
  await queueOrRun('deleteBooks', { ids })
}

export async function markBookOpened(id) {
  await patchCachedBook(id, { lastOpenedAt: Date.now() })
  await queueOrRun('markBookOpened', { id })
}

export async function updateBookDetails(id, updates) {
  const optimistic = await patchCachedBook(id, updates)
  const fresh = await queueOrRun('updateBookDetails', { id, updates })
  if (fresh) await cacheBook(fresh)
  return fresh || optimistic
}

// Sorts books into shelf sections on the server. Online only, best effort:
// a book that can't be sorted now is tried again on a later visit.
export async function classifyBooks(ids, opts) {
  if (!isOnline() || !ids?.length) return 0
  try {
    return await serverClassifyBooks(ids, opts)
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('classifyBooks failed', err?.message || err)
    return 0
  }
}

export async function updateBookProgress(id, page) {
  const book = await getCachedBook(id)
  const patch = { currentPage: page }
  if (book) {
    if (['To Read', 'Paused'].includes(book.status)) patch.status = 'In Progress'
    if (book.totalPages > 0 && page >= book.totalPages) patch.status = 'Read'
  }
  await patchCachedBook(id, patch)
  await queueOrRun('updateBookProgress', { id, page })
}

export async function updateBookTotalPages(id, total) {
  await patchCachedBook(id, { totalPages: total })
  await queueOrRun('updateBookTotalPages', { id, total })
}

export async function updateBooksStatus(ids, status) {
  await Promise.all(ids.map((id) => patchCachedBook(id, { status })))
  await queueOrRun('updateBooksStatus', { ids, status })
}

// ─── Notes (one model: a note belongs to a book and a page) ────────────────

export async function addNote(bookId, page, content) {
  const note = { id: uuidv4(), page, content, timestamp: Date.now() }
  const book = await getCachedBook(bookId)
  if (book) await patchCachedBook(bookId, { notes: [...(book.notes || []), note] })
  await queueOrRun('addNote', { bookId, page, content, id: note.id })
  return note
}

export async function updateNote(bookId, noteId, content) {
  const book = await getCachedBook(bookId)
  if (book) {
    const notes = (book.notes || []).map((n) => (n.id === noteId ? { ...n, content, timestamp: Date.now() } : n))
    await patchCachedBook(bookId, { notes })
  }
  await queueOrRun('updateNote', { bookId, noteId, content })
}

export async function deleteNote(bookId, noteId) {
  const book = await getCachedBook(bookId)
  if (book) await patchCachedBook(bookId, { notes: (book.notes || []).filter((n) => n.id !== noteId) })
  await queueOrRun('deleteNote', { bookId, noteId })
}

// ─── Reading sessions ──────────────────────────────────────────────────────

const SESSION_WINDOW_DAYS = 35

export async function saveSession(session) {
  await cacheSession({ ...session, pending: true })
  try {
    if (!isOnline()) throw new Error('offline')
    if ((await getQueuedMutations()).length > 0) throw new Error('queue not empty')
    await serverSaveSession(session)
    await cacheSession({ ...session, pending: false })
  } catch {
    // Collapse repeated saves of the same session into one queued write.
    const queue = await getQueuedMutations()
    for (const m of queue) {
      if (m.kind === 'saveSession' && m.args.session.id === session.id) await removeMutation(m.id)
    }
    await enqueueMutation({ kind: 'saveSession', args: { session } })
  }
}

// Sessions from roughly the last month, newest first.
export async function getRecentSessions() {
  const since = Date.now() - SESSION_WINDOW_DAYS * 24 * 60 * 60 * 1000
  if (isOnline()) {
    try {
      const fresh = await serverGetSessions(since)
      await cacheSessions(fresh, since)
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('getRecentSessions: serving from this device', err?.message || err)
    }
  }
  const all = await getCachedSessions()
  return all.filter((s) => s.startedAt >= since).sort((a, b) => b.startedAt - a.startedAt)
}

// ─── Sync: replay queued writes ────────────────────────────────────────────

const STALE_MUTATION_MS = 14 * 24 * 60 * 60 * 1000
let flushing = false

export async function flushQueue() {
  if (flushing || !isOnline()) return { processed: 0, failed: 0 }
  flushing = true
  let processed = 0
  let failed = 0
  try {
    const queue = await getQueuedMutations()
    for (const m of queue) {
      const dispatch = dispatchers[m.kind]
      if (!dispatch) {
        await removeMutation(m.id)
        continue
      }
      try {
        await dispatch(m.args)
        await removeMutation(m.id)
        if (m.kind === 'saveSession') await cacheSession({ ...m.args.session, pending: false })
        processed++
      } catch (err) {
        failed++
        // eslint-disable-next-line no-console
        console.warn(`flushQueue: ${m.kind} failed, will retry later`, err?.message || err)
        // A write the server keeps rejecting for two weeks will never succeed.
        if (Date.now() - (m.queuedAt || 0) > STALE_MUTATION_MS) await removeMutation(m.id)
      }
    }
    if (processed > 0) await setMeta('lastSync:queue', Date.now())
  } finally {
    flushing = false
  }
  return { processed, failed }
}

let listenersAttached = false

export function startSyncListener(onSync) {
  if (listenersAttached || typeof window === 'undefined') return
  listenersAttached = true
  const handler = async () => {
    const result = await flushQueue()
    if (onSync) onSync(result)
  }
  window.addEventListener('online', handler)
  // Retry now and then in case the first attempt hit a hiccup.
  window.setInterval(handler, 60 * 1000)
  if (isOnline()) handler()
}

export async function getPendingMutationCount() {
  const queue = await getQueuedMutations()
  return queue.length
}

// What the reader wants to be called (user_metadata.display_name). A copy is
// kept on this device, marked pending until the server has it, so the name
// survives an offline or failed save and is sent again on the next visit.
const nameKey = (userId) => `bookwise-display-name:${userId}`

export async function saveDisplayName(userId, name) {
  try {
    localStorage.setItem(nameKey(userId), JSON.stringify({ name, pending: true }))
  } catch {}
  const { error } = await getBrowserClient().auth.updateUser({ data: { display_name: name } })
  if (error) throw error
  try {
    localStorage.setItem(nameKey(userId), JSON.stringify({ name, pending: false }))
  } catch {}
}

// Returns { name, pending } or null.
export function getLocalDisplayName(userId) {
  try {
    const raw = localStorage.getItem(nameKey(userId))
    if (raw == null) return null
    const v = JSON.parse(raw)
    return typeof v?.name === 'string' ? v : null
  } catch {
    return null
  }
}

function forgetLocalDisplayName() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k && k.startsWith('bookwise-display-name:')) localStorage.removeItem(k)
    }
  } catch {}
}
