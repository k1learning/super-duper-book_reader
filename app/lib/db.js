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
  moveBookId,
  patchCachedBook,
  putLocalFile,
  putThumb,
  remapBookId,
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

// Books the server knows about are the truth, except for writes it hasn't
// received yet: a book, note or page saved offline must not disappear from
// the screen (or the cache) on the next refresh.
function applyPending(books, queue) {
  let out = books
  const patch = (id, fn) => {
    out = out.map((b) => (b.id === id ? { ...b, ...fn(b) } : b))
  }
  for (const { kind, args, queuedAt } of queue) {
    if (kind === 'deleteBooks') out = out.filter((b) => !args.ids.includes(b.id))
    else if (kind === 'markBookOpened') patch(args.id, (b) => ({ lastOpenedAt: Math.max(b.lastOpenedAt || 0, queuedAt || 0) }))
    else if (kind === 'updateBookDetails') patch(args.id, () => args.updates)
    else if (kind === 'updateBookProgress') patch(args.id, (b) => progressPatch(b, args.page, args))
    else if (kind === 'updateBookTotalPages') patch(args.id, () => ({ totalPages: args.total }))
    else if (kind === 'updateBooksStatus') args.ids.forEach((id) => patch(id, () => ({ status: args.status })))
    else if (kind === 'addNote') {
      patch(args.bookId, (b) => {
        const notes = b.notes || []
        if (notes.some((n) => n.id === args.id)) return {}
        return { notes: [...notes, { id: args.id, page: args.page, content: args.content, timestamp: queuedAt || Date.now() }] }
      })
    } else if (kind === 'updateNote') {
      patch(args.bookId, (b) => ({ notes: (b.notes || []).map((n) => (n.id === args.noteId ? { ...n, content: args.content } : n)) }))
    } else if (kind === 'deleteNote') {
      patch(args.bookId, (b) => ({ notes: (b.notes || []).filter((n) => n.id !== args.noteId) }))
    }
  }
  return out
}

// Runs a server read and layers the unsent writes on top. The queue is read
// on both sides of the request, because a write can be queued or sent while
// it is in flight.
async function readWithPending(read) {
  const before = await getQueuedMutations()
  const fresh = await read()
  const after = await getQueuedMutations()
  const seen = new Set(before.map((m) => m.id))
  return { fresh, queue: [...before, ...after.filter((m) => !seen.has(m.id))], after }
}

async function fetchBooks() {
  const { fresh, queue, after } = await readWithPending(serverGetBooks)
  const freshIds = new Set(fresh.map((b) => b.id))
  const pendingAdds = new Set(after.filter((m) => m.kind === 'addBook').map((m) => m.args.id))
  const unsent = pendingAdds.size ? (await getCachedBooks()).filter((b) => pendingAdds.has(b.id) && !freshIds.has(b.id)) : []
  return applyPending([...unsent, ...fresh], queue)
}

export async function getBooks() {
  if (isOnline()) {
    try {
      const fresh = await fetchBooks()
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
      const { fresh, queue } = await readWithPending(() => serverGetBook(id))
      if (fresh) {
        const [book] = applyPending([fresh], queue)
        if (!book) return null
        await cacheBook(book)
        return book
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

// Storing a PDF fails when the disk (or the browser's share of it) is full.
async function keepFile(bookId, file, info) {
  try {
    await putLocalFile(bookId, file, info)
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[Bookwise] Could not store the file', err)
    throw new Error(
      err?.name === 'QuotaExceededError'
        ? 'Not enough space in this browser. Remove some copies in Settings and try again.'
        : "This browser couldn't store the file. Try again."
    )
  }
}

// Files are added two at a time, and a downloads folder often holds the same
// PDF twice ("book.pdf", "book (1).pdf"). The second one waits for the first,
// then finds it on the shelf.
const addingByFingerprint = new Map()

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
  const earlier = addingByFingerprint.get(fingerprint) || Promise.resolve()
  const mine = earlier.catch(() => {}).then(() => addCheckedPdf(file, fingerprint))
  addingByFingerprint.set(fingerprint, mine)
  try {
    return await mine
  } finally {
    if (addingByFingerprint.get(fingerprint) === mine) addingByFingerprint.delete(fingerprint)
  }
}

async function addCheckedPdf(file, fingerprint) {
  // Already on the shelf (known on this device)?
  const known = (await getCachedBooks()).find((b) => b.fingerprint === fingerprint)
  if (known) {
    const local = await getLocalFile(known.id)
    if (local) return { status: 'duplicate', book: known }
    await keepFile(known.id, file, { fingerprint })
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

  // The file first: a book without its PDF is no use on the shelf.
  await keepFile(draft.id, file, { fingerprint })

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
  if (clean.id !== draft.id) await moveBookId(draft.id, clean.id)
  await cacheBook(clean)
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
  await keepFile(book.id, file, { fingerprint })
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
  updateBookProgress: ({ id, page, reopen }) => serverUpdateBookProgress(id, page, { reopen }),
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

// Mirrors updateBookProgress in actions/books.js.
function progressPatch(book, page, { reopen = false } = {}) {
  const patch = { currentPage: page }
  if (['To Read', 'Paused'].includes(book.status)) patch.status = 'In Progress'
  if (reopen && book.status === 'Read' && page < book.totalPages) patch.status = 'In Progress'
  if (book.totalPages > 0 && page >= book.totalPages) patch.status = 'Read'
  return patch
}

export async function updateBookProgress(id, page, { reopen = false } = {}) {
  const book = await getCachedBook(id)
  if (book) await patchCachedBook(id, progressPatch(book, page, { reopen }))
  await queueOrRun('updateBookProgress', { id, page, reopen })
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
    const movedIds = new Map()
    for (const m of queue) {
      const dispatch = dispatchers[m.kind]
      if (!dispatch) {
        await removeMutation(m.id)
        continue
      }
      const args = [...movedIds].reduce((a, [from, to]) => remapBookId(a, from, to), m.args)
      try {
        const result = await dispatch(args)
        await removeMutation(m.id)
        if (m.kind === 'saveSession') await cacheSession({ ...args.session, pending: false })
        // Already on the account from another device: the notes and progress
        // queued behind this add belong to that book.
        if (m.kind === 'addBook' && result?.duplicate && result.id !== args.id) {
          movedIds.set(args.id, result.id)
          await moveBookId(args.id, result.id)
        }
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
