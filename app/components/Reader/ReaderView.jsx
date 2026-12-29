'use client'

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, List, Maximize2, Minus, NotebookPen, Plus, X } from 'lucide-react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/esm/Page/TextLayer.css'
import 'react-pdf/dist/esm/Page/AnnotationLayer.css'
import { getBook, getBookFile, markBookOpened, updateBookProgress, updateBookTotalPages } from '../../lib/db'
import { getSnapshot, putSnapshot } from '../../lib/cache'
import { LARGE_FILE_BYTES, WORKER_SRC, formatBytes } from '../../lib/localFiles'
import { useLibrary } from '../LibraryContext'
import ReconnectFile from '../ReconnectFile'
import PageJump from './PageJump'
import ReaderContents from './ReaderContents'
import ReaderNotes from './ReaderNotes'
import useMarks, { placeAt } from './useMarks'
import useReadingSession from './useReadingSession'

if (typeof window !== 'undefined') {
  pdfjs.GlobalWorkerOptions.workerSrc = WORKER_SRC
}

const GAP = 16
const MAX_WIDTH = 900
const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
const NOTES_PREF = 'bookwise:notesOpen'

function isTyping(target) {
  const tag = target?.tagName
  // The page slider keeps focus after a drag; paging keys should still work.
  if (tag === 'INPUT' && target.type === 'range') return false
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable
}

function PasswordPrompt({ reason, onSubmit, onCancel }) {
  const [value, setValue] = useState('')
  return (
    <form
      className="reader-message"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit(value)
      }}
    >
      <strong>This PDF is password protected.</strong>
      <span className="meta">{reason === 2 ? 'That password didn’t work. Try again.' : 'Enter its password to open it. Bookwise doesn’t store it.'}</span>
      <label htmlFor="pdf-password" className="sr-only">PDF password</label>
      <input id="pdf-password" type="password" className="input" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Back</button>
        <button type="submit" className="btn btn-primary">Open</button>
      </div>
    </form>
  )
}

// The page shape (height / width) most of the book uses, from a sample of
// pages. Page 1 alone is often a cover with a different shape.
async function commonRatio(pdf) {
  const n = Math.min(15, pdf.numPages)
  const sample = Array.from({ length: n }, (_, i) => 1 + Math.floor((i * pdf.numPages) / n))
  const counts = new Map()
  let best = null
  const pages = await Promise.all(sample.map((p) => pdf.getPage(p).catch(() => null)))
  for (const page of pages) {
    if (!page) continue
    const vp = page.getViewport({ scale: 1 })
    if (!(vp.width > 0)) continue
    const key = (vp.height / vp.width).toFixed(2)
    const entry = counts.get(key) || { count: 0, ratio: vp.height / vp.width }
    entry.count++
    counts.set(key, entry)
    if (!best || entry.count > best.count) best = entry
  }
  return best?.ratio || null
}

// Every page gets the same slot. A page that's taller than the slot is
// scaled down to fit, so nothing is cut off.
function FittedPage({ pageNumber, width, height, onRenderSuccess }) {
  const [ratio, setRatio] = useState(null)
  const fitted = ratio && width * ratio > height * 1.005 ? Math.floor(height / ratio) : width
  return (
    <Page
      pageNumber={pageNumber}
      width={fitted}
      renderAnnotationLayer
      renderTextLayer
      loading=""
      onLoadSuccess={(p) => p.originalWidth > 0 && setRatio(p.originalHeight / p.originalWidth)}
      onRenderSuccess={onRenderSuccess}
    />
  )
}

export default function ReaderView({ bookId, initialPage, onClose }) {
  const { books, refresh } = useLibrary()
  const libraryBook = books.find((b) => b.id === bookId)
  const [fallbackBook, setFallbackBook] = useState(null)
  const book = libraryBook || fallbackBook

  const [file, setFile] = useState(null) // { blob } | 'missing' | null (loading)
  const [pdf, setPdf] = useState(null)
  const [numPages, setNumPages] = useState(0)
  const [ratio, setRatio] = useState(1.414) // height / width of page 1
  const [containerWidth, setContainerWidth] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [page, setPage] = useState(() => Math.max(1, initialPage || 1))
  const [notesOpen, setNotesOpen] = useState(false)
  const [contentsOpen, setContentsOpen] = useState(false)
  const [hoverPage, setHoverPage] = useState(null) // page under the pointer on the slider
  const [hoverMark, setHoverMark] = useState(null) // marker under the pointer
  const [barHidden, setBarHidden] = useState(false)
  const [snapshot, setSnapshot] = useState(null)
  const [snapshotDone, setSnapshotDone] = useState(false)
  const [password, setPassword] = useState(null) // { callback, reason }
  const [loadError, setLoadError] = useState(null)
  // Set after a jump: { from, to, hold }. Offers a way back to `from`. With
  // `hold` (looking up a note) the saved place stays at `from` meanwhile.
  const [jump, setJump] = useState(null)

  const scrollerRef = useRef(null)
  const startPageRef = useRef(null)
  const positionedRef = useRef(false)
  const lastScrollRef = useRef(0)
  const resumePageRef = useRef(1) // the saved page when the book was opened
  const openedFinishedRef = useRef(false)
  const pinRef = useRef(null) // { top, page }: where the last goTo landed

  // Book details may not be in the library yet (e.g. opened from a link).
  useEffect(() => {
    if (!libraryBook && bookId) getBook(bookId).then(setFallbackBook)
  }, [bookId, libraryBook])

  // Where to open: a note's page if one was asked for, else the saved page.
  if (book && startPageRef.current === null) {
    startPageRef.current = Math.max(1, initialPage || book.currentPage || 1)
    resumePageRef.current = book.currentPage || 1
    openedFinishedRef.current = book.status === 'Read'
  }

  useEffect(() => {
    try {
      const pref = localStorage.getItem(NOTES_PREF)
      setNotesOpen(pref === null ? window.innerWidth >= 1280 : pref === '1')
    } catch {
      // ignore
    }
  }, [])

  const toggleNotes = (open) => {
    setNotesOpen(open)
    try {
      if (window.innerWidth >= 1024) localStorage.setItem(NOTES_PREF, open ? '1' : '0')
    } catch {
      // ignore
    }
  }

  // Load the PDF from this device (or, for older books, once from Storage).
  const bookKey = book?.id
  const loadFile = useCallback(async () => {
    if (!book) return
    setFile(null)
    const res = await getBookFile(book).catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[Bookwise] Could not read the file on this device', err)
      return null
    })
    setFile(res ? { blob: res.blob } : 'missing')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookKey])

  useEffect(() => {
    loadFile()
  }, [loadFile])

  useEffect(() => {
    if (!bookKey) return
    markBookOpened(bookKey)
    getSnapshot(bookKey).then((s) => s && setSnapshot(s))
  }, [bookKey])

  // Track the scroller's size.
  useEffect(() => {
    const node = scrollerRef.current
    if (!node) return undefined
    const measure = () => {
      setContainerWidth(node.clientWidth)
      setViewportHeight(node.clientHeight)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(node)
    return () => ro.disconnect()
  }, [file])

  const baseWidth = Math.max(200, Math.min(containerWidth - 32, MAX_WIDTH))
  const pageWidth = Math.round(baseWidth * zoom)
  const pageHeight = Math.round(pageWidth * ratio)
  const slot = pageHeight + GAP
  const totalHeight = numPages ? numPages * slot + GAP : 0
  const pageTop = useCallback((p) => GAP + (p - 1) * slot, [slot])

  const goTo = useCallback(
    (p) => {
      const node = scrollerRef.current
      if (!node || !numPages) return
      const target = Math.min(Math.max(1, p), numPages)
      const top = Math.min(pageTop(target) - GAP / 2, Math.max(0, node.scrollHeight - node.clientHeight))
      // Short pages near the end can't all reach the top of the screen, so
      // remember which one was asked for instead of guessing from the scroll.
      pinRef.current = { top, page: target }
      node.scrollTo({ top })
      setPage(target)
    },
    [numPages, pageTop]
  )

  // Jump straight to the resume page as soon as the layout is known.
  useEffect(() => {
    if (positionedRef.current || !numPages || !containerWidth) return
    positionedRef.current = true
    const start = Math.min(startPageRef.current || 1, numPages)
    setPage(start)
    pinRef.current = { top: -1, page: start }
    const resume = Math.min(resumePageRef.current, numPages)
    if (initialPage && start < resume) setJump({ from: resume, to: start, hold: true })
    requestAnimationFrame(() => goTo(pinRef.current?.page || start))
    // So Space and the arrow keys scroll without clicking the page first.
    if (!isTyping(document.activeElement)) scrollerRef.current?.focus({ preventScroll: true })
  }, [numPages, containerWidth, goTo, initialPage])

  // Keep the same spot on the same page when zoom, the notes panel or the
  // window size changes.
  const pageRef = useRef(page)
  pageRef.current = page
  const slotRef = useRef(slot)
  useLayoutEffect(() => {
    const before = slotRef.current
    slotRef.current = slot
    const node = scrollerRef.current
    if (!node || !positionedRef.current || before === slot) return
    node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2
    if (pinRef.current) {
      goTo(pinRef.current.page)
      return
    }
    node.scrollTo({ top: GAP / 2 + ((lastScrollRef.current - GAP / 2) / before) * slot })
  }, [slot, goTo])

  const onScroll = useCallback(() => {
    const node = scrollerRef.current
    if (!node || !slot) return
    const top = node.scrollTop
    setScrollTop(top)
    if (pinRef.current && Math.abs(top - pinRef.current.top) > 2) pinRef.current = null
    if (pinRef.current) {
      setPage(pinRef.current.page)
    } else if (top > 0 && top + node.clientHeight >= node.scrollHeight - 2) {
      setPage(numPages || 1)
    } else {
      // Never look further than half a page down: slides are short, and a
      // third of the screen could already be the page after.
      const mid = top + Math.min(node.clientHeight / 3, slot / 2)
      setPage(Math.min(Math.max(1, Math.floor((mid - GAP / 2) / slot) + 1), numPages || 1))
    }
    // On phones, tuck the bottom bar away while reading down; bring it back on scroll up.
    // Jumps (buttons, slider, typed page) keep it: the next tap needs it.
    if (pinRef.current || top < lastScrollRef.current - 4) setBarHidden(false)
    else if (top > lastScrollRef.current + 4 && top > 80) setBarHidden(true)
    lastScrollRef.current = top
  }, [slot, numPages])

  // Save progress a moment after the page settles, and once more on close
  // so a quick "read a page and leave" isn't lost.
  const savedPageRef = useRef(null)
  useEffect(() => {
    if (book && savedPageRef.current === null) savedPageRef.current = book.currentPage
  }, [book])
  // Finishing and then paging back in the same sitting (or jumping to the
  // index and back) isn't finishing; the book goes back to Reading.
  const saveProgress = useCallback(
    (p) => {
      savedPageRef.current = p
      return updateBookProgress(bookKey, p, { reopen: !openedFinishedRef.current })
    },
    [bookKey]
  )
  const holdRef = useRef(false)
  holdRef.current = Boolean(jump?.hold)
  useEffect(() => {
    if (!jump) return
    // Reading on from where they landed, or past the old place: the offer
    // to go back has served its purpose.
    if (jump.hold ? page >= jump.from : Math.abs(page - jump.to) > 2) setJump(null)
  }, [page, jump])
  useEffect(() => {
    if (!book || !numPages || !positionedRef.current || jump?.hold) return undefined
    if (page === savedPageRef.current) return undefined
    const t = setTimeout(() => saveProgress(page), 800)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, numPages, jump])
  useEffect(() => {
    if (!bookKey) return undefined
    return () => {
      const last = pageRef.current
      const save = positionedRef.current && !holdRef.current && last !== savedPageRef.current ? saveProgress(last) : Promise.resolve()
      // Home should show the new page and this session straight away.
      save.finally(() => setTimeout(refresh, 300))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookKey])

  // Keep an image of the page being read, so reopening this book shows it
  // instantly while the PDF loads.
  useEffect(() => {
    if (!book || !numPages) return undefined
    const t = setTimeout(() => {
      const canvas = scrollerRef.current?.querySelector(`[data-page="${page}"] canvas`)
      if (!canvas || !canvas.width) return
      try {
        const scale = Math.min(1, 900 / canvas.width)
        const c = document.createElement('canvas')
        c.width = Math.round(canvas.width * scale)
        c.height = Math.round(canvas.height * scale)
        c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height)
        putSnapshot(book.id, page, c.toDataURL('image/jpeg', 0.7), c.width)
      } catch {
        // ignore
      }
    }, 2500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, numPages, zoom])

  // Keyboard paging.
  useEffect(() => {
    const onKey = (e) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault()
        goTo(pageRef.current + 1)
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault()
        goTo(pageRef.current - 1)
      } else if (e.key === 'Escape' && !notesOpen) {
        onClose()
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => ZOOMS.find((v) => v > z) || z)
      } else if (e.key === '-') {
        setZoom((z) => [...ZOOMS].reverse().find((v) => v < z) || z)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [goTo, onClose, notesOpen])

  // A jump to a chosen page, with a way back.
  const jumpTo = (p, { hold = false } = {}) => {
    const from = jump?.hold ? jump.from : pageRef.current
    goTo(p)
    setJump(from === p ? null : { from, to: p, hold: hold && p < from })
  }

  const focusPages = () => scrollerRef.current?.focus({ preventScroll: true })

  // Where a page sits along the bottom bar, and the marker nearest a click.
  const barPercent = (p) => (numPages > 1 ? ((p - 1) / (numPages - 1)) * 100 : 0)
  const markNear = (e) => {
    const box = e.currentTarget.querySelector('.reader-ticks-scale') || e.currentTarget
    const { left, width } = box.getBoundingClientRect()
    let best = null
    let bestGap = e.nativeEvent.pointerType === 'touch' ? 24 : 10
    for (const m of contents.marks) {
      const gap = Math.abs(e.clientX - (left + (barPercent(m.page) / 100) * width))
      if (gap < bestGap) {
        best = m
        bestGap = gap
      }
    }
    return best
  }

  const sessionSeconds = useReadingSession(book?.id, page, Boolean(numPages))

  const contents = useMarks(book?.id, pdf)
  const place = placeAt(contents.marks, page)

  const onDocumentLoad = async (pdf) => {
    setLoadError(null)
    setPassword(null)
    try {
      const common = await commonRatio(pdf)
      if (common) setRatio(common)
    } catch {
      // keep default ratio
    }
    setNumPages(pdf.numPages)
    setPdf(pdf)
    if (book && book.totalPages !== pdf.numPages) {
      await updateBookTotalPages(book.id, pdf.numPages)
      refresh()
    }
  }

  // Only pages near the viewport get a canvas; everything else is an empty
  // slot of the right height, so long books stay light.
  const visible = useMemo(() => {
    if (!numPages || !slot) return []
    const lowMemory = typeof navigator !== 'undefined' && navigator.deviceMemory && navigator.deviceMemory <= 2
    const buffer = lowMemory ? 0 : 1
    const first = Math.max(1, Math.floor(scrollTop / slot) + 1 - buffer)
    const last = Math.min(numPages, Math.floor((scrollTop + (viewportHeight || 800)) / slot) + 1 + buffer)
    const out = []
    for (let p = first; p <= last; p++) out.push(p)
    return out
  }, [numPages, slot, scrollTop, viewportHeight])

  const blob = file && file !== 'missing' ? file.blob : null
  const docOptions = useMemo(() => ({ isEvalSupported: false }), [])

  if (!book) {
    return (
      <div className="reader">
        <div className="reader-center">Opening…</div>
      </div>
    )
  }

  const minutes = Math.floor(sessionSeconds / 60)
  const hoverPlace = placeAt(contents.marks, hoverPage || 1)
  const showSnapshot = snapshot && !snapshotDone && snapshot.page === startPageRef.current

  return (
    <div className="reader" role="dialog" aria-label={`Reading ${book.title}`}>
      <header className="reader-top">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Back">
          <ArrowLeft size={22} />
        </button>
        <div className="reader-title">
          <strong>{book.title}</strong>
          <span>
            {numPages ? (
              <>
                Page <PageJump page={page} numPages={numPages} onJump={jumpTo} onDone={focusPages} label="Go to page" /> of {numPages}
              </>
            ) : file === 'missing' ? 'File not on this device' : 'Opening…'}
            {numPages > 0 && (place.chapter || place.book) ? (
              <span className="reader-place">· {(place.chapter || place.book).title}</span>
            ) : null}
            {minutes >= 1 ? <span className="reader-hide-mobile">{`· ${minutes} min this session`}</span> : null}
          </span>
        </div>
        {numPages > 0 && (
          <button type="button" className="reader-btn" onClick={() => setContentsOpen(!contentsOpen)} aria-expanded={contentsOpen} aria-label="Contents">
            <List size={18} aria-hidden />
            <span className="reader-btn-label">Contents</span>
          </button>
        )}
        <button type="button" className="reader-btn" onClick={() => toggleNotes(!notesOpen)} aria-expanded={notesOpen}>
          <NotebookPen size={18} aria-hidden />
          <span className="reader-btn-label">Notes{(book.notes || []).length ? ` (${book.notes.length})` : ''}</span>
        </button>
      </header>

      <div className="reader-body">
        {contentsOpen && numPages > 0 && (
          <ReaderContents
            page={page}
            numPages={numPages}
            contents={contents}
            onClose={() => setContentsOpen(false)}
            onGoToPage={(p) => {
              jumpTo(p)
              if (window.innerWidth < 1024) setContentsOpen(false)
            }}
          />
        )}
        <div className="reader-pages" ref={scrollerRef} onScroll={onScroll} tabIndex={-1}>
          {file === 'missing' ? (
            <div className="reader-center">
              <div className="reader-message">
                <ReconnectFile book={book} onConnected={() => { refresh(); loadFile() }} dark />
              </div>
            </div>
          ) : !blob ? (
            <div className="reader-center">
              {showSnapshot ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={snapshot.dataUrl} alt="" style={{ width: Math.min(baseWidth || snapshot.width, snapshot.width * 2), maxWidth: '100%', boxShadow: '0 2px 10px rgba(0,0,0,0.35)' }} />
              ) : (
                <span className="meta">Opening…</span>
              )}
            </div>
          ) : (
            <Document
              file={blob}
              options={docOptions}
              onLoadSuccess={onDocumentLoad}
              onLoadError={(err) => {
                // eslint-disable-next-line no-console
                console.error('[Bookwise] PDF failed to load', err)
                setLoadError(err)
              }}
              onPassword={(callback, reason) => setPassword({ callback, reason })}
              // While a password is needed, PDF.js is still "loading", so the
              // prompt has to live here to be seen.
              loading={
                <div className="reader-center">
                  {password ? (
                    <PasswordPrompt
                      reason={password.reason}
                      onSubmit={(pw) => {
                        const cb = password.callback
                        setPassword(null)
                        cb(pw)
                      }}
                      onCancel={onClose}
                    />
                  ) : showSnapshot ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={snapshot.dataUrl} alt="" style={{ width: Math.min(baseWidth, snapshot.width * 2), maxWidth: '100%', boxShadow: '0 2px 10px rgba(0,0,0,0.35)' }} />
                  ) : (
                    <div className="reader-message">
                      <span>Opening your book…</span>
                      {blob.size > LARGE_FILE_BYTES && (
                        <span className="meta">Large book ({formatBytes(blob.size)}). The first open can take a few seconds.</span>
                      )}
                    </div>
                  )}
                </div>
              }
              error={
                <div className="reader-center">
                  <div className="reader-message">
                    <strong>This PDF couldn&apos;t be opened.</strong>
                    <span className="meta">
                      {loadError?.name === 'InvalidPDFException'
                        ? 'The file looks damaged. Try adding a fresh copy.'
                        : `Something went wrong reading this file${loadError?.name ? ` (${loadError.name})` : ''}. Try reloading the page.`}
                    </span>
                    <ReconnectFile book={{ ...book, fingerprint: null }} onConnected={() => { refresh(); loadFile() }} dark />
                  </div>
                </div>
              }
            >
              {numPages > 0 ? (
                <div className="reader-pages-inner" style={{ width: pageWidth, height: totalHeight }}>
                  {visible.map((p) => (
                    <div key={p} className="reader-page" data-page={p} style={{ top: pageTop(p), width: pageWidth, height: pageHeight }}>
                      <span className="reader-page-num" aria-hidden>{p}</span>
                      {showSnapshot && p === startPageRef.current && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="reader-page-snapshot" src={snapshot.dataUrl} alt="" />
                      )}
                      <FittedPage
                        pageNumber={p}
                        width={pageWidth}
                        height={pageHeight}
                        onRenderSuccess={() => p === startPageRef.current && setSnapshotDone(true)}
                      />
                    </div>
                  ))}
                </div>
              ) : null}
            </Document>
          )}
        </div>
        <ReaderNotes
          book={book}
          page={page}
          open={notesOpen}
          onClose={() => toggleNotes(false)}
          onGoToPage={(p) => {
            jumpTo(p, { hold: true })
            if (window.innerWidth < 1024) toggleNotes(false)
          }}
        />
      </div>

      {jump && (
        <div className="reader-return" role="status">
          <button type="button" onClick={() => { goTo(jump.from); setJump(null) }}>
            Back to page {jump.from}
          </button>
          <button type="button" onClick={() => setJump(null)} aria-label={`Stay on page ${page}`} title="Stay here">
            <X size={16} />
          </button>
        </div>
      )}

      {numPages > 0 && (
        <div className={`reader-bar${barHidden ? ' hidden' : ''}`}>
          <button type="button" className="icon-btn" onClick={() => goTo(page - 1)} disabled={page <= 1} aria-label="Previous page">
            <ChevronLeft size={20} />
          </button>
          <label htmlFor="page-slider" className="sr-only">Page</label>
          <div
            className={`reader-slider${contents.marks.length ? ' marked' : ''}`}
            onPointerMove={(e) => {
              if (e.pointerType === 'touch') return
              const box = e.currentTarget.getBoundingClientRect()
              const at = (e.clientX - box.left - 8) / Math.max(1, box.width - 16)
              setHoverPage(Math.round(1 + Math.min(1, Math.max(0, at)) * (numPages - 1)))
              setHoverMark(e.target.closest('.reader-ticks') ? markNear(e) : null)
            }}
            onPointerLeave={() => {
              setHoverPage(null)
              setHoverMark(null)
            }}
          >
            {/* Clicking a marker opens its page. Markers can sit a few pixels
                apart, so the click goes to the nearest one. Hidden from screen
                readers: the Contents list has the same links. */}
            <div
              className="reader-ticks"
              aria-hidden
              style={{ cursor: hoverMark ? 'pointer' : 'default' }}
              onClick={(e) => {
                const mark = markNear(e)
                if (!mark) return
                jumpTo(mark.page)
                focusPages()
              }}
            >
              <div className="reader-ticks-scale">
                {contents.marks.map((m) => (
                  <span
                    key={m.key}
                    className={`tick ${m.kind}${m.starred ? ' starred' : ''}${m.key === hoverMark?.key ? ' hot' : ''}`}
                    style={{ left: `${barPercent(m.page)}%` }}
                  />
                ))}
                {hoverPage !== null && (
                  <span className="tick-label" style={{ left: `${barPercent(hoverMark?.page || hoverPage)}%` }}>
                    {(hoverMark
                      ? [hoverMark.title, `Page ${hoverMark.page}`]
                      : [hoverPlace.book?.title, hoverPlace.chapter?.title, `Page ${hoverPage}`]
                    ).filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
            </div>
            <input
              id="page-slider"
              type="range"
              min={1}
              max={numPages}
              value={page}
              onChange={(e) => {
                setJump(null)
                goTo(Number(e.target.value))
              }}
              aria-valuetext={`Page ${page} of ${numPages}`}
            />
          </div>
          <span className="reader-bar-page">
            <PageJump page={page} numPages={numPages} onJump={jumpTo} onDone={focusPages} label="Go to page (bottom bar)" />
            <span className="reader-hide-mobile">/ {numPages}</span>
          </span>
          <button type="button" className="icon-btn" onClick={() => goTo(page + 1)} disabled={page >= numPages} aria-label="Next page">
            <ChevronRight size={20} />
          </button>
          <div className="reader-bar-group">
            <button type="button" className="icon-btn" onClick={() => setZoom((z) => [...ZOOMS].reverse().find((v) => v < z) || z)} disabled={zoom <= ZOOMS[0]} aria-label="Zoom out">
              <Minus size={18} />
            </button>
            <span className="reader-zoom-label reader-hide-mobile" aria-live="polite">{Math.round(zoom * 100)}%</span>
            <button type="button" className="icon-btn" onClick={() => setZoom((z) => ZOOMS.find((v) => v > z) || z)} disabled={zoom >= ZOOMS[ZOOMS.length - 1]} aria-label="Zoom in">
              <Plus size={18} />
            </button>
            <button type="button" className="icon-btn" onClick={() => setZoom(1)} disabled={zoom === 1} aria-label="Fit width" title="Fit width">
              <Maximize2 size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
