'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Maximize2, Minus, NotebookPen, Plus } from 'lucide-react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/esm/Page/TextLayer.css'
import 'react-pdf/dist/esm/Page/AnnotationLayer.css'
import { getBook, getBookFile, markBookOpened, updateBookProgress, updateBookTotalPages } from '../../lib/db'
import { getSnapshot, putSnapshot } from '../../lib/cache'
import { LARGE_FILE_BYTES, WORKER_SRC, formatBytes } from '../../lib/localFiles'
import { useLibrary } from '../LibraryContext'
import ReconnectFile from '../ReconnectFile'
import ReaderNotes from './ReaderNotes'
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

export default function ReaderView({ bookId, initialPage, onClose }) {
  const { books, refresh } = useLibrary()
  const libraryBook = books.find((b) => b.id === bookId)
  const [fallbackBook, setFallbackBook] = useState(null)
  const book = libraryBook || fallbackBook

  const [file, setFile] = useState(null) // { blob } | 'missing' | null (loading)
  const [numPages, setNumPages] = useState(0)
  const [ratio, setRatio] = useState(1.414) // height / width of page 1
  const [containerWidth, setContainerWidth] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [page, setPage] = useState(() => Math.max(1, initialPage || 1))
  const [notesOpen, setNotesOpen] = useState(false)
  const [barHidden, setBarHidden] = useState(false)
  const [snapshot, setSnapshot] = useState(null)
  const [snapshotDone, setSnapshotDone] = useState(false)
  const [password, setPassword] = useState(null) // { callback, reason }
  const [loadError, setLoadError] = useState(null)

  const scrollerRef = useRef(null)
  const startPageRef = useRef(null)
  const positionedRef = useRef(false)
  const lastScrollRef = useRef(0)

  // Book details may not be in the library yet (e.g. opened from a link).
  useEffect(() => {
    if (!libraryBook && bookId) getBook(bookId).then(setFallbackBook)
  }, [bookId, libraryBook])

  // Where to open: a note's page if one was asked for, else the saved page.
  if (book && startPageRef.current === null) {
    startPageRef.current = Math.max(1, initialPage || book.currentPage || 1)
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
    const res = await getBookFile(book)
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
    (p, smooth = false) => {
      const node = scrollerRef.current
      if (!node || !numPages) return
      const target = Math.min(Math.max(1, p), numPages)
      node.scrollTo({ top: pageTop(target) - GAP / 2, behavior: smooth ? 'smooth' : 'auto' })
    },
    [numPages, pageTop]
  )

  // Jump straight to the resume page as soon as the layout is known.
  useEffect(() => {
    if (positionedRef.current || !numPages || !containerWidth) return
    positionedRef.current = true
    const start = Math.min(startPageRef.current || 1, numPages)
    setPage(start)
    requestAnimationFrame(() => goTo(start))
  }, [numPages, containerWidth, goTo])

  // Keep the same page in view when zoom or window size changes.
  const pageRef = useRef(page)
  pageRef.current = page
  useEffect(() => {
    if (positionedRef.current) goTo(pageRef.current)
  }, [slot, goTo])

  const onScroll = useCallback(() => {
    const node = scrollerRef.current
    if (!node || !slot) return
    const top = node.scrollTop
    setScrollTop(top)
    const mid = top + node.clientHeight / 3
    const p = Math.min(Math.max(1, Math.floor((mid - GAP / 2) / slot) + 1), numPages || 1)
    setPage(p)
    // On phones, tuck the bottom bar away while reading down; bring it back on scroll up.
    setBarHidden(top > lastScrollRef.current + 4 && top > 80)
    if (top < lastScrollRef.current - 4) setBarHidden(false)
    lastScrollRef.current = top
  }, [slot, numPages])

  // Save progress a moment after the page settles, and once more on close
  // so a quick "read a page and leave" isn't lost.
  const savedPageRef = useRef(null)
  useEffect(() => {
    if (book && savedPageRef.current === null) savedPageRef.current = book.currentPage
  }, [book])
  useEffect(() => {
    if (!book || !numPages || !positionedRef.current) return undefined
    if (page === savedPageRef.current) return undefined
    const t = setTimeout(() => {
      savedPageRef.current = page
      updateBookProgress(book.id, page)
    }, 800)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, numPages])
  useEffect(() => {
    if (!bookKey) return undefined
    return () => {
      const last = pageRef.current
      const save = positionedRef.current && last !== savedPageRef.current ? updateBookProgress(bookKey, last) : Promise.resolve()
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

  const sessionSeconds = useReadingSession(book?.id, page, Boolean(numPages))

  const onDocumentLoad = async (pdf) => {
    setLoadError(null)
    setPassword(null)
    try {
      const first = await pdf.getPage(1)
      const vp = first.getViewport({ scale: 1 })
      if (vp.width > 0) setRatio(vp.height / vp.width)
    } catch {
      // keep default ratio
    }
    setNumPages(pdf.numPages)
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
  const showSnapshot = snapshot && !snapshotDone && snapshot.page === startPageRef.current

  return (
    <div className="reader" role="dialog" aria-label={`Reading ${book.title}`}>
      <header className="reader-top">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Back">
          <ArrowLeft size={22} />
        </button>
        <div className="reader-title">
          <strong>{book.title}</strong>
          <span aria-live="polite">
            {numPages ? `Page ${page} of ${numPages}` : file === 'missing' ? 'File not on this device' : 'Opening…'}
            {minutes >= 1 ? ` · ${minutes} min this session` : ''}
          </span>
        </div>
        <button type="button" className="reader-btn" onClick={() => toggleNotes(!notesOpen)} aria-expanded={notesOpen}>
          <NotebookPen size={18} aria-hidden />
          <span className="reader-btn-label">Notes{(book.notes || []).length ? ` (${book.notes.length})` : ''}</span>
        </button>
      </header>

      <div className="reader-body">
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
              loading={
                <div className="reader-center">
                  {showSnapshot ? (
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
              {password ? (
                <div className="reader-center">
                  <PasswordPrompt
                    reason={password.reason}
                    onSubmit={(pw) => {
                      const cb = password.callback
                      setPassword(null)
                      cb(pw)
                    }}
                    onCancel={onClose}
                  />
                </div>
              ) : numPages > 0 ? (
                <div className="reader-pages-inner" style={{ width: pageWidth, height: totalHeight }}>
                  {visible.map((p) => (
                    <div key={p} className="reader-page" data-page={p} style={{ top: pageTop(p), width: pageWidth, height: pageHeight }}>
                      <span className="reader-page-num" aria-hidden>{p}</span>
                      {showSnapshot && p === startPageRef.current && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="reader-page-snapshot" src={snapshot.dataUrl} alt="" />
                      )}
                      <Page
                        pageNumber={p}
                        width={pageWidth}
                        renderAnnotationLayer
                        renderTextLayer
                        loading=""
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
            goTo(p, true)
            if (window.innerWidth < 1024) toggleNotes(false)
          }}
        />
      </div>

      {numPages > 0 && (
        <div className={`reader-bar${barHidden ? ' hidden' : ''}`}>
          <button type="button" className="icon-btn" onClick={() => goTo(page - 1)} disabled={page <= 1} aria-label="Previous page">
            <ChevronLeft size={20} />
          </button>
          <label htmlFor="page-slider" className="sr-only">Page</label>
          <input
            id="page-slider"
            type="range"
            min={1}
            max={numPages}
            value={page}
            onChange={(e) => goTo(Number(e.target.value))}
            aria-valuetext={`Page ${page} of ${numPages}`}
          />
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
