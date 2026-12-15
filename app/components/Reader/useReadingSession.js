'use client'

import { useEffect, useRef, useState } from 'react'
import { v4 as uuidv4 } from 'uuid'
import { saveSession } from '../../lib/db'

// Stop counting after this long without any scroll, key, touch or pointer
// movement (the reader probably walked away).
const IDLE_AFTER_MS = 3 * 60 * 1000
// A page counts as read only after this many active seconds on it, so
// flicking or jumping through a book doesn't count as reading it.
const MIN_SECONDS_PER_PAGE = 6
// Sessions shorter than this aren't saved (opened by mistake, etc).
const MIN_SESSION_SECONDS = 20
const SAVE_EVERY_SECONDS = 30

// Records one reading session while the reader is open: when it started and
// ended, which pages were actually read, and how many seconds were active
// (tab visible and the reader not idle). Returns active seconds so far.
export default function useReadingSession(bookId, page, ready) {
  const pageRef = useRef(page)
  pageRef.current = page
  const [activeSeconds, setActiveSeconds] = useState(0)

  useEffect(() => {
    if (!ready || !bookId) return undefined
    const s = {
      id: uuidv4(),
      bookId,
      startedAt: Date.now(),
      startPage: pageRef.current,
      dwell: new Map(),
      active: 0,
      lastActivity: Date.now(),
      savedActive: 0,
    }

    const persist = () => {
      if (s.active < MIN_SESSION_SECONDS || s.active === s.savedActive) return
      s.savedActive = s.active
      let pagesRead = 0
      for (const seconds of s.dwell.values()) if (seconds >= MIN_SECONDS_PER_PAGE) pagesRead++
      saveSession({
        id: s.id,
        bookId,
        startedAt: s.startedAt,
        endedAt: Date.now(),
        startPage: s.startPage,
        endPage: pageRef.current,
        pagesRead,
        activeSeconds: s.active,
      }).catch(() => {})
    }

    const touch = () => {
      s.lastActivity = Date.now()
    }
    const events = ['scroll', 'wheel', 'keydown', 'pointermove', 'pointerdown', 'touchstart']
    events.forEach((e) => window.addEventListener(e, touch, { passive: true, capture: true }))

    const tick = setInterval(() => {
      const visible = document.visibilityState === 'visible'
      if (!visible || Date.now() - s.lastActivity > IDLE_AFTER_MS) return
      s.active += 1
      const p = pageRef.current
      s.dwell.set(p, (s.dwell.get(p) || 0) + 1)
      setActiveSeconds(s.active)
      if (s.active - s.savedActive >= SAVE_EVERY_SECONDS) persist()
    }, 1000)

    const onHide = () => {
      if (document.visibilityState === 'hidden') persist()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', persist)

    return () => {
      clearInterval(tick)
      events.forEach((e) => window.removeEventListener(e, touch, { capture: true }))
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', persist)
      persist()
    }
  }, [bookId, ready])

  return activeSeconds
}
