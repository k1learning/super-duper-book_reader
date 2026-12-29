'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { getMeta, marksKey, outlineKey, setMeta } from '../../lib/cache'
import { findMarks } from '../../lib/outline.mjs'

// Raise this when heading detection changes, so books are read again.
const OUTLINE_VERSION = 1
const NO_EDITS = { added: [], removed: [], starred: [] }

const keyOf = (m) => m.id || `${m.page}:${m.title}`

// Where each Book and chapter starts: found in the PDF (once, then kept on
// this device), plus the reader's own marks and stars.
export default function useMarks(bookId, pdf) {
  const [found, setFound] = useState(null) // { source, marks, hasText }
  const [scanned, setScanned] = useState(0)
  const [edits, setEdits] = useState(NO_EDITS)

  useEffect(() => {
    if (!bookId) return undefined
    let cancelled = false
    getMeta(marksKey(bookId))
      .then((saved) => !cancelled && saved && setEdits({ ...NO_EDITS, ...saved }))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [bookId])

  useEffect(() => {
    if (!bookId || !pdf) return undefined
    let cancelled = false
    setFound(null)
    setScanned(0)
    const run = async () => {
      const saved = await getMeta(outlineKey(bookId)).catch(() => null)
      if (cancelled) return
      if (saved?.version === OUTLINE_VERSION && saved.fingerprint === pdf.fingerprints?.[0]) {
        setFound(saved)
        return
      }
      const result = await findMarks(pdf, { isCancelled: () => cancelled, onProgress: setScanned })
      if (cancelled || !result) return
      setFound(result)
      await setMeta(outlineKey(bookId), { ...result, version: OUTLINE_VERSION, fingerprint: pdf.fingerprints?.[0] })
    }
    // Let the page being read appear first.
    const t = setTimeout(() => {
      run().catch((err) => {
        if (cancelled) return
        // eslint-disable-next-line no-console
        console.warn('[Bookwise] Could not look for chapters', err)
        setFound({ source: 'none', marks: [], hasText: true })
      })
    }, 1000)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [bookId, pdf])

  const change = useCallback(
    (fn) => {
      const next = fn(edits)
      setEdits(next)
      setMeta(marksKey(bookId), next).catch(() => {})
    },
    [bookId, edits]
  )

  const marks = useMemo(() => {
    const removed = new Set(edits.removed)
    const starred = new Set(edits.starred)
    return [...(found?.marks || []), ...edits.added]
      .map((m) => ({ ...m, key: keyOf(m), starred: starred.has(keyOf(m)) }))
      .filter((m) => !removed.has(m.key))
      .sort((a, b) => a.page - b.page || (a.kind === b.kind ? 0 : a.kind === 'book' ? -1 : 1))
  }, [found, edits])

  return {
    marks,
    searching: Boolean(pdf) && !found,
    scanned,
    hasText: found?.hasText !== false,
    addMark: ({ kind, title, page }) =>
      change((e) => ({ ...e, added: [...e.added, { id: `mine-${Date.now()}`, kind, title, page }] })),
    removeMark: (mark) =>
      change((e) =>
        mark.id ? { ...e, added: e.added.filter((m) => m.id !== mark.id) } : { ...e, removed: [...e.removed, mark.key] }
      ),
    toggleStar: (mark) =>
      change((e) => ({
        ...e,
        starred: e.starred.includes(mark.key) ? e.starred.filter((k) => k !== mark.key) : [...e.starred, mark.key],
      })),
    restoreMarks: edits.removed.length ? () => change((e) => ({ ...e, removed: [] })) : null,
  }
}

// The Book and chapter a page falls in.
export function placeAt(marks, page) {
  let book = null
  let chapter = null
  for (const m of marks) {
    if (m.page > page) break
    if (m.kind === 'book') {
      book = m
      chapter = null
    } else chapter = m
  }
  return { book, chapter }
}
