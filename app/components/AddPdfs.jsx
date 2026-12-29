'use client'

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, ChevronDown, ChevronUp, FolderOpen, Loader2, Upload, X } from 'lucide-react'
import { addPdfFile } from '../lib/db'
import { LARGE_FILE_BYTES, filesFromDrop, formatBytes } from '../lib/localFiles'
import { useLibrary } from './LibraryContext'
import Dialog from './Dialog'

const SAMPLE_URL = '/sample/reading-with-bookwise.pdf'
const SAMPLE_NAME = 'Reading with Bookwise (sample).pdf'
// Two at a time: reading and rendering a cover is CPU-bound, and more than
// two at once makes an older laptop stutter without finishing sooner.
const CONCURRENCY = 2

function isPdfFile(f) {
  return /\.pdf$/i.test(f.name || '') || f.type === 'application/pdf'
}

const DONE_STATES = ['added', 'reconnected', 'duplicate', 'error']

// ─── Import manager ─────────────────────────────────────────────────────────
// One import queue for the whole app. Progress shows in the drop zone that
// started it *and* in a floating card that stays on screen whatever page the
// reader is on, so "did anything happen?" never has to be asked.

const ImportContext = createContext(null)

export function ImportProvider({ onOpenBook, onShowShelf, children }) {
  const { refresh } = useLibrary()
  const [jobs, setJobs] = useState([])
  const [panelOpen, setPanelOpen] = useState(false)
  const [batch, setBatch] = useState(0) // goes up each time files are added
  const queueRef = useRef([])
  const activeRef = useRef(0)
  const refreshTimer = useRef(null)
  const batchRef = useRef({ single: false })

  const update = (key, patch) => setJobs((list) => list.map((j) => (j.key === key ? { ...j, ...patch } : j)))

  // Refresh the shelf as books land, but not more than about once a second.
  const refreshSoon = useCallback(() => {
    clearTimeout(refreshTimer.current)
    refreshTimer.current = setTimeout(refresh, 600)
  }, [refresh])

  const pump = useCallback(() => {
    while (activeRef.current < CONCURRENCY && queueRef.current.length) {
      const { key, file } = queueRef.current.shift()
      activeRef.current++
      update(key, { state: 'working', startedAt: Date.now() })
      addPdfFile(file)
        .then((result) => {
          update(key, { state: result.status, bookId: result.book.id, title: result.book.title })
          if (result.status !== 'duplicate') refreshSoon()
        })
        .catch((err) => update(key, { state: 'error', message: err.message || 'Could not add this file.' }))
        .finally(() => {
          activeRef.current--
          pump()
        })
    }
  }, [refreshSoon])

  const addFiles = useCallback(
    (fileList, { single = false } = {}) => {
      const all = Array.from(fileList || [])
      const files = all.filter(isPdfFile)
      const skipped = all.length - files.length
      const stamp = Date.now()
      const newJobs = files.map((f, i) => ({ key: `${stamp}-${i}`, name: f.name, size: f.size, state: 'waiting' }))
      if (skipped > 0 && files.length === 0) {
        newJobs.push({ key: `${stamp}-skip`, name: all.length === 1 ? all[0].name : `${skipped} files`, state: 'error', message: 'Only PDF files can be added.' })
      }
      if (!newJobs.length) return
      setBatch((n) => n + 1)
      // A finished batch is cleared when a new one starts.
      setJobs((list) => [...(list.every((j) => DONE_STATES.includes(j.state)) ? [] : list), ...newJobs])
      batchRef.current = { single: single || files.length === 1 }
      setPanelOpen(files.length <= 8)
      files.forEach((file, i) => queueRef.current.push({ key: newJobs[i].key, file }))
      pump()
    },
    [pump]
  )

  const addSample = useCallback(async () => {
    const key = `sample-${Date.now()}`
    setJobs([{ key, name: 'Sample book', state: 'working' }])
    try {
      const res = await fetch(SAMPLE_URL)
      if (!res.ok) throw new Error('Could not load the sample book.')
      const blob = await res.blob()
      setJobs([])
      addFiles([new File([blob], SAMPLE_NAME, { type: 'application/pdf' })], { single: true })
    } catch (err) {
      update(key, { state: 'error', message: err.message })
    }
  }, [addFiles])

  const total = jobs.length
  const finished = jobs.filter((j) => DONE_STATES.includes(j.state)).length
  const busy = total > 0 && finished < total
  const summary = useMemo(() => {
    const count = (s) => jobs.filter((j) => j.state === s).length
    return { added: count('added'), reconnected: count('reconnected'), duplicate: count('duplicate'), failed: count('error') }
  }, [jobs])

  // One book added on its own (or the sample): open it straight away.
  const wasBusy = useRef(false)
  useEffect(() => {
    if (busy) {
      wasBusy.current = true
      return
    }
    if (!wasBusy.current) return
    wasBusy.current = false
    clearTimeout(refreshTimer.current)
    refresh()
    const ok = jobs.filter((j) => j.state === 'added' || j.state === 'reconnected')
    if (batchRef.current.single && ok.length === 1 && summary.failed === 0) {
      onOpenBook?.(ok[0].bookId)
      setJobs([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy])

  const value = useMemo(
    () => ({ jobs, total, finished, busy, summary, addFiles, addSample, clear: () => setJobs([]), batch, panelOpen, setPanelOpen }),
    [jobs, total, finished, busy, summary, addFiles, addSample, batch, panelOpen]
  )

  return (
    <ImportContext.Provider value={value}>
      {children}
      <ImportPanel onShowShelf={onShowShelf} />
      <WindowDropTarget />
    </ImportContext.Provider>
  )
}

export function useImport() {
  return useContext(ImportContext)
}

// ─── Pieces ─────────────────────────────────────────────────────────────────

function JobRow({ job }) {
  const icon =
    job.state === 'error' ? (
      <AlertCircle size={16} className="job-icon err" aria-hidden />
    ) : job.state === 'working' ? (
      <Loader2 size={16} className="job-icon spin" aria-hidden />
    ) : DONE_STATES.includes(job.state) ? (
      <Check size={16} className="job-icon ok" aria-hidden />
    ) : (
      <span className="job-icon dot" aria-hidden />
    )
  const label = {
    waiting: 'Waiting',
    working: job.size > LARGE_FILE_BYTES ? `Reading ${formatBytes(job.size)}…` : 'Adding…',
    added: 'Added',
    reconnected: 'Reconnected to your notes',
    duplicate: 'Already on your shelf',
    error: job.message || 'Could not add this file',
  }[job.state]
  return (
    <li className={`job-row ${job.state}`}>
      {icon}
      <span className="job-name" title={job.name}>{job.title || job.name.replace(/\.pdf$/i, '')}</span>
      <span className="job-state">{label}</span>
    </li>
  )
}

function ProgressBar({ value, max }) {
  return (
    <div className="import-bar" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <div style={{ width: `${max ? Math.max(4, (value / max) * 100) : 0}%` }} />
    </div>
  )
}

function doneHeadline({ added, reconnected, duplicate, failed }) {
  const parts = []
  if (added) parts.push(`${added} ${added === 1 ? 'book' : 'books'} added`)
  if (reconnected) parts.push(`${reconnected} reconnected`)
  if (duplicate) parts.push(`${duplicate} already on your shelf`)
  if (failed) parts.push(`${failed} couldn't be added`)
  return parts.join(' · ') || 'Done'
}

// Floating card, bottom of the screen: live count, bar, and the file list.
function ImportPanel({ onShowShelf }) {
  const imp = useImport()
  if (!imp || imp.total === 0) return null
  const { jobs, total, finished, busy, summary, panelOpen, setPanelOpen, clear } = imp
  const current = jobs.find((j) => j.state === 'working')
  return (
    <section className={`import-panel${busy ? ' busy' : ' done'}`} aria-label="Adding books" aria-live="polite">
      <div className="import-panel-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <strong>{busy ? `Adding books · ${finished} of ${total}` : doneHeadline(summary)}</strong>
          <div className="caption import-current">
            {busy
              ? current
                ? current.name
                : 'Starting…'
              : summary.failed
                ? 'See the list for what went wrong.'
                : 'They’re on your shelf, stored only on this device.'}
          </div>
        </div>
        <button type="button" className="icon-btn" onClick={() => setPanelOpen(!panelOpen)} aria-expanded={panelOpen} aria-label={panelOpen ? 'Hide file list' : 'Show file list'}>
          {panelOpen ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
        {!busy && (
          <button type="button" className="icon-btn" onClick={clear} aria-label="Close">
            <X size={18} />
          </button>
        )}
      </div>
      <ProgressBar value={finished} max={total} />
      {panelOpen && (
        <ul className="job-list">
          {jobs.map((j) => <JobRow key={j.key} job={j} />)}
        </ul>
      )}
      {!busy && summary.added + summary.reconnected > 0 && (
        <div className="import-panel-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              clear()
              onShowShelf?.()
            }}
          >
            View your shelf
          </button>
        </div>
      )}
    </section>
  )
}

// Drag PDFs anywhere onto the window.
function WindowDropTarget() {
  const imp = useImport()
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  useEffect(() => {
    const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files')
    const enter = (e) => {
      if (!hasFiles(e)) return
      depth.current++
      setOver(true)
    }
    const leave = () => {
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setOver(false)
    }
    const overFn = (e) => hasFiles(e) && e.preventDefault()
    const drop = (e) => {
      if (!hasFiles(e)) return
      depth.current = 0
      setOver(false)
      // A drop zone on the page has already handled its own drop.
      if (e.defaultPrevented) return
      e.preventDefault()
      filesFromDrop(e.dataTransfer).then((files) => imp?.addFiles(files))
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', overFn)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', overFn)
      window.removeEventListener('drop', drop)
    }
  }, [imp])
  if (!over) return null
  return (
    <div className="window-drop" aria-hidden>
      <div>
        <Upload size={36} />
        <strong>Drop to add to your shelf</strong>
        <span>PDFs stay on this device</span>
      </div>
    </div>
  )
}

// Drop zone. While an import runs it turns into the progress view itself,
// right where the reader's eyes already are.
export function DropZone({ compact = false, showSample = false }) {
  const imp = useImport()
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef(null)
  const folderRef = useRef(null)
  const depth = useRef(0)
  const { busy, total, finished, jobs, addFiles, addSample } = imp
  const current = jobs.find((j) => j.state === 'working')

  return (
    <div
      className={`dropzone${dragging ? ' dragging' : ''}${busy ? ' importing' : ''}`}
      onDragEnter={(e) => {
        e.preventDefault()
        depth.current++
        setDragging(true)
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setDragging(false)
      }}
      onDrop={(e) => {
        // Not stopPropagation: the window overlay needs this event to close.
        e.preventDefault()
        depth.current = 0
        setDragging(false)
        filesFromDrop(e.dataTransfer).then((files) => addFiles(files))
      }}
    >
      {busy ? (
        <div className="dropzone-progress" role="status">
          <Loader2 size={compact ? 24 : 32} className="spin" color="var(--color-action)" aria-hidden />
          <strong style={{ fontSize: compact ? '1rem' : '1.125rem' }}>
            {total === 1 ? 'Adding your book…' : `Adding ${Math.min(finished + 1, total)} of ${total} books…`}
          </strong>
          <ProgressBar value={finished} max={total} />
          <span className="meta import-current">{current ? current.name : 'Starting…'}</span>
          <span className="caption">Books appear on your shelf as each one finishes. You can keep using Bookwise.</span>
        </div>
      ) : (
        <>
          <Upload size={compact ? 24 : 32} color="var(--color-action)" aria-hidden />
          <strong style={{ fontSize: compact ? '1rem' : '1.125rem' }}>Drop your PDFs here</strong>
          <span className="meta">They stay on this device. Only your notes and progress sync to your account.</span>
          <div className="dropzone-actions">
            <button type="button" className="btn btn-primary" onClick={() => fileRef.current?.click()}>
              Choose PDFs
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => folderRef.current?.click()}>
              <FolderOpen size={18} aria-hidden /> Add a folder
            </button>
            {showSample && (
              <button type="button" className="btn btn-ghost" onClick={addSample}>
                Try a sample book
              </button>
            )}
          </div>
        </>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          addFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={folderRef}
        type="file"
        webkitdirectory=""
        directory=""
        multiple
        hidden
        onChange={(e) => {
          addFiles(e.target.files)
          e.target.value = ''
        }}
      />
    </div>
  )
}

// "Add PDFs" button: pick files, then the dialog gets out of the way and the
// floating progress card takes over.
export function AddPdfsDialog({ onClose }) {
  const imp = useImport()
  const startedWith = useRef(imp.batch)
  useEffect(() => {
    if (imp.batch !== startedWith.current) onClose()
  }, [imp.batch, onClose])
  return (
    <Dialog title="Add PDFs" onClose={onClose}>
      <DropZone compact />
      <p className="caption" style={{ marginTop: 'var(--space-3)' }}>
        Tip: you can also drag PDFs onto any page.
      </p>
    </Dialog>
  )
}
