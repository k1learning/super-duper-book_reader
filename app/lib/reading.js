// Pure helpers for the calm progress views. Everything here is derived from
// reading sessions, never from the current page number.

const DAY_MS = 24 * 60 * 60 * 1000

// A reader who has been away this long gets the welcome-back card.
export const WELCOME_BACK_AFTER_DAYS = 3

// A day counts as a reading day once any real session was saved that day
// (sessions under 20 active seconds aren't saved at all).
const MIN_ACTIVE_SECONDS_FOR_A_DAY = 20

export const STATUS_LABELS = {
  'To Read': 'Not started',
  'In Progress': 'Reading',
  Read: 'Finished',
  Paused: 'Set aside',
}

export function statusLabel(status) {
  return STATUS_LABELS[status] || STATUS_LABELS['To Read']
}

function startOfDay(ts) {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

// The last 7 days, oldest first, ending today.
// { days: [{ date, label, read }], daysRead, minutes, pages, pagesPerHour }
export function summarizeWeek(sessions, now = Date.now()) {
  const today = startOfDay(now)
  const first = today - 6 * DAY_MS
  const secondsByDay = new Map()
  let seconds = 0
  let pages = 0
  for (const s of sessions) {
    if (s.startedAt < first) continue
    const day = startOfDay(s.startedAt)
    secondsByDay.set(day, (secondsByDay.get(day) || 0) + (s.activeSeconds || 0))
    seconds += s.activeSeconds || 0
    pages += s.pagesRead || 0
  }
  const days = []
  for (let i = 0; i < 7; i++) {
    const date = first + i * DAY_MS
    days.push({
      date,
      label: new Date(date).toLocaleDateString(undefined, { weekday: 'narrow' }),
      fullLabel: new Date(date).toLocaleDateString(undefined, { weekday: 'long' }),
      read: (secondsByDay.get(date) || 0) >= MIN_ACTIVE_SECONDS_FOR_A_DAY,
      isToday: date === today,
    })
  }
  const minutes = Math.round(seconds / 60)
  return {
    days,
    daysRead: days.filter((d) => d.read).length,
    seconds,
    minutes,
    pages,
    pagesPerHour: seconds >= 5 * 60 && pages > 0 ? Math.round(pages / (seconds / 3600)) : null,
  }
}

// Seconds per page across the given sessions, or null if there isn't enough
// reading yet to say.
export function secondsPerPage(sessions) {
  let seconds = 0
  let pages = 0
  for (const s of sessions) {
    seconds += s.activeSeconds || 0
    pages += s.pagesRead || 0
  }
  if (pages < 3 || seconds < 120) return null
  return seconds / pages
}

// "about 4 h left at your pace", or null.
export function timeLeftLabel(book, sessions) {
  if (!book?.totalPages || book.totalPages <= book.currentPage) return null
  const forBook = sessions.filter((s) => s.bookId === book.id)
  const spp = secondsPerPage(forBook) ?? secondsPerPage(sessions)
  if (!spp) return null
  const minutes = Math.round(((book.totalPages - book.currentPage) * spp) / 60)
  if (minutes < 60) return `about ${Math.max(1, minutes)} min left at your pace`
  const hours = minutes / 60
  return `about ${hours < 10 ? Math.round(hours * 2) / 2 : Math.round(hours)} h left at your pace`
}

// The book to put first on Home: the one most recently opened or read.
export function lastReadBook(books, sessions) {
  const lastByBook = new Map()
  for (const s of sessions) {
    lastByBook.set(s.bookId, Math.max(lastByBook.get(s.bookId) || 0, s.endedAt || s.startedAt))
  }
  let best = null
  let bestAt = 0
  for (const b of books) {
    const at = Math.max(b.lastOpenedAt || 0, lastByBook.get(b.id) || 0)
    if (at > bestAt && b.status !== 'Read') {
      best = b
      bestAt = at
    }
  }
  return best ? { book: best, at: bestAt } : null
}

// When the reader last read anything at all.
export function lastReadAt(books, sessions) {
  let at = 0
  for (const s of sessions) at = Math.max(at, s.endedAt || s.startedAt)
  for (const b of books) at = Math.max(at, b.lastOpenedAt || 0)
  return at || null
}

export function isComeback(lastAt, now = Date.now()) {
  return Boolean(lastAt) && now - lastAt >= WELCOME_BACK_AFTER_DAYS * DAY_MS
}

export function progressPercent(book) {
  if (!book?.totalPages) return 0
  return Math.min(100, Math.round((book.currentPage / book.totalPages) * 100))
}

export function formatMinutes(minutes) {
  if (minutes < 1) return 'under 1 min'
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${m} min` : `${h} h`
}
