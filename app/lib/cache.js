'use client'

// On-device storage, backed by IndexedDB.
//
//   books      book metadata + notes (mirrors the account, for offline use)
//   files      the reader's PDFs. Bookwise never uploads them: this is the
//              only copy Bookwise keeps, and it stays on this device.
//   thumbs     small cover images rendered from page 1 when a book is added
//   snapshots  an image of the last-read page, shown instantly on reopen
//   sessions   recent reading sessions (for "This week" while offline)
//   mutations  writes made offline, replayed when back online
//   meta       small key/value settings

import { openDB } from 'idb'

const DB_NAME = 'bookwise'
const DB_VERSION = 1
const LEGACY_DB_NAME = 'bookos-cache'

const STORES = {
  books: 'books',
  files: 'files',
  thumbs: 'thumbs',
  snapshots: 'snapshots',
  sessions: 'sessions',
  mutations: 'mutations',
  meta: 'meta',
}

let dbPromise = null

export function getCacheDB() {
  if (typeof indexedDB === 'undefined') return null
  if (!dbPromise) {
    // The pre-Bookwise cache only held copies of PDFs that are still in
    // Storage; drop it so it doesn't use disk space forever.
    try {
      indexedDB.deleteDatabase(LEGACY_DB_NAME)
    } catch {
      // ignore
    }
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        for (const name of [STORES.books, STORES.files, STORES.thumbs, STORES.snapshots, STORES.sessions]) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains(STORES.mutations)) {
          db.createObjectStore(STORES.mutations, { keyPath: 'id', autoIncrement: true })
        }
        if (!db.objectStoreNames.contains(STORES.meta)) {
          db.createObjectStore(STORES.meta)
        }
      },
    })
  }
  return dbPromise
}

export function isOnline() {
  if (typeof navigator === 'undefined') return true
  return navigator.onLine !== false
}

// ─── Books ──────────────────────────────────────────────────────────────────

export async function cacheBooks(books) {
  const db = await getCacheDB()
  if (!db) return
  const tx = db.transaction(STORES.books, 'readwrite')
  await tx.store.clear()
  await Promise.all(books.map((b) => tx.store.put(b)))
  await tx.done
}

export async function cacheBook(book) {
  const db = await getCacheDB()
  if (!db || !book) return
  await db.put(STORES.books, book)
}

export async function removeCachedBook(id) {
  const db = await getCacheDB()
  if (!db) return
  await Promise.all(
    [STORES.books, STORES.files, STORES.thumbs, STORES.snapshots].map((s) => db.delete(s, id).catch(() => {}))
  )
  await Promise.all([outlineKey(id), marksKey(id)].map((k) => db.delete(STORES.meta, k).catch(() => {})))
}

export async function removeCachedBooks(ids) {
  await Promise.all(ids.map(removeCachedBook))
}

export async function getCachedBooks() {
  const db = await getCacheDB()
  if (!db) return []
  const books = await db.getAll(STORES.books)
  return books.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
}

export async function getCachedBook(id) {
  const db = await getCacheDB()
  if (!db) return null
  return (await db.get(STORES.books, id)) || null
}

export async function patchCachedBook(id, patch) {
  const db = await getCacheDB()
  if (!db) return null
  const existing = await db.get(STORES.books, id)
  if (!existing) return null
  const next = { ...existing, ...patch }
  await db.put(STORES.books, next)
  return next
}

// ─── Local PDF files ────────────────────────────────────────────────────────

export async function putLocalFile(bookId, file, info = {}) {
  const db = await getCacheDB()
  if (!db) return
  await db.put(STORES.files, {
    id: bookId,
    blob: file,
    name: info.name || file.name || '',
    size: file.size,
    fingerprint: info.fingerprint || null,
    storedAt: Date.now(),
  })
}

export async function getLocalFile(bookId) {
  const db = await getCacheDB()
  if (!db) return null
  return (await db.get(STORES.files, bookId)) || null
}

export async function removeLocalFile(bookId) {
  const db = await getCacheDB()
  if (!db) return
  await db.delete(STORES.files, bookId)
  await db.delete(STORES.snapshots, bookId).catch(() => {})
}

// id → size, without loading the blobs into memory.
export async function listLocalFiles() {
  const db = await getCacheDB()
  if (!db) return {}
  const out = {}
  let cursor = await db.transaction(STORES.files).store.openCursor()
  while (cursor) {
    out[cursor.key] = { size: cursor.value.size || 0, name: cursor.value.name || '' }
    cursor = await cursor.continue()
  }
  return out
}

// ─── Thumbnails and last-page snapshots ────────────────────────────────────

export async function putThumb(bookId, dataUrl) {
  const db = await getCacheDB()
  if (!db || !dataUrl) return
  await db.put(STORES.thumbs, { id: bookId, dataUrl })
}

export async function getAllThumbs() {
  const db = await getCacheDB()
  if (!db) return {}
  const rows = await db.getAll(STORES.thumbs)
  return Object.fromEntries(rows.map((r) => [r.id, r.dataUrl]))
}

export async function putSnapshot(bookId, page, dataUrl, width) {
  const db = await getCacheDB()
  if (!db || !dataUrl) return
  await db.put(STORES.snapshots, { id: bookId, page, dataUrl, width })
}

export async function getSnapshot(bookId) {
  const db = await getCacheDB()
  if (!db) return null
  return (await db.get(STORES.snapshots, bookId)) || null
}

// ─── Reading sessions ───────────────────────────────────────────────────────

export async function cacheSession(session) {
  const db = await getCacheDB()
  if (!db || !session) return
  await db.put(STORES.sessions, session)
}

export async function cacheSessions(sessions, since) {
  const db = await getCacheDB()
  if (!db) return
  const tx = db.transaction(STORES.sessions, 'readwrite')
  // Keep local sessions newer than `since` that the server hasn't seen yet.
  const local = await tx.store.getAll()
  const serverIds = new Set(sessions.map((s) => s.id))
  await tx.store.clear()
  await Promise.all(sessions.map((s) => tx.store.put(s)))
  await Promise.all(
    local.filter((s) => !serverIds.has(s.id) && s.startedAt >= since && s.pending).map((s) => tx.store.put(s))
  )
  await tx.done
}

export async function getCachedSessions() {
  const db = await getCacheDB()
  if (!db) return []
  return db.getAll(STORES.sessions)
}

// ─── Mutation queue ─────────────────────────────────────────────────────────

export async function enqueueMutation(mutation) {
  const db = await getCacheDB()
  if (!db) return
  await db.add(STORES.mutations, { ...mutation, queuedAt: Date.now() })
}

export async function getQueuedMutations() {
  const db = await getCacheDB()
  if (!db) return []
  return db.getAll(STORES.mutations)
}

export async function removeMutation(id) {
  const db = await getCacheDB()
  if (!db) return
  await db.delete(STORES.mutations, id)
}

// A book added offline turned out to be on the account already, under
// another id: move everything on this device over to that id.
export async function moveBookId(from, to) {
  const db = await getCacheDB()
  if (!db || from === to) return
  for (const store of [STORES.files, STORES.thumbs, STORES.snapshots]) {
    const row = await db.get(store, from)
    if (!row) continue
    if (!(await db.get(store, to))) await db.put(store, { ...row, id: to })
    await db.delete(store, from)
  }
  for (const key of [outlineKey, marksKey]) {
    const value = await db.get(STORES.meta, key(from))
    if (value === undefined) continue
    if ((await db.get(STORES.meta, key(to))) === undefined) await db.put(STORES.meta, value, key(to))
    await db.delete(STORES.meta, key(from))
  }
  await db.delete(STORES.books, from)
  for (const s of await db.getAll(STORES.sessions)) {
    if (s.bookId === from) await db.put(STORES.sessions, { ...s, bookId: to })
  }
  for (const m of await db.getAll(STORES.mutations)) {
    if (m.kind !== 'addBook') await db.put(STORES.mutations, { ...m, args: remapBookId(m.args, from, to) })
  }
}

export function remapBookId(args, from, to) {
  const out = { ...args }
  if (out.id === from) out.id = to
  if (out.bookId === from) out.bookId = to
  if (out.ids) out.ids = out.ids.map((id) => (id === from ? to : id))
  if (out.session?.bookId === from) out.session = { ...out.session, bookId: to }
  return out
}

// ─── Chapter marks (in the meta store, keyed by book) ─────────────────────

export const outlineKey = (bookId) => `outline:${bookId}` // found in the PDF
export const marksKey = (bookId) => `marks:${bookId}` // the reader's own

// ─── Meta ───────────────────────────────────────────────────────────────────

export async function setMeta(key, value) {
  const db = await getCacheDB()
  if (!db) return
  await db.put(STORES.meta, value, key)
}

export async function getMeta(key) {
  const db = await getCacheDB()
  if (!db) return null
  return (await db.get(STORES.meta, key)) ?? null
}

// ─── Reset ──────────────────────────────────────────────────────────────────

// Account data (books, notes, sessions, queued writes) belongs to one
// account. PDF files, thumbnails and snapshots belong to the device, but are
// keyed by book id, so a different account can't see or match them either.
export async function clearAllCache() {
  const db = await getCacheDB()
  if (!db) return
  await Promise.all(Object.values(STORES).map((store) => db.clear(store)))
}
