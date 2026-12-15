'use client'

import React, { useCallback, useRef, useState } from 'react'
import { Check, FolderOpen, Upload } from 'lucide-react'
import { addPdfFile } from '../lib/db'
import { LARGE_FILE_BYTES, formatBytes } from '../lib/localFiles'
import Dialog from './Dialog'

const SAMPLE_URL = '/sample/reading-with-bookwise.pdf'
const SAMPLE_NAME = 'Reading with Bookwise (sample).pdf'

function isPdfFile(f) {
  return /\.pdf$/i.test(f.name || '') || f.type === 'application/pdf'
}

// Adds PDFs one by one and reports progress for each. Files never leave
// the device: see addPdfFile in lib/db.js.
export function useAddPdfs({ onDone } = {}) {
  const [items, setItems] = useState([])
  const [busy, setBusy] = useState(false)

  const addFiles = useCallback(
    async (fileList) => {
      const files = Array.from(fileList || []).filter(isPdfFile)
      const skipped = Array.from(fileList || []).length - files.length
      if (files.length === 0) {
        setItems([{ key: 'none', name: skipped ? 'Only PDF files can be added.' : 'No files chosen.', state: 'error' }])
        return []
      }
      setBusy(true)
      const start = files.map((f, i) => ({
        key: `${Date.now()}-${i}`,
        name: f.name,
        size: f.size,
        state: 'waiting',
      }))
      setItems(start)
      const results = []
      for (let i = 0; i < files.length; i++) {
        setItems((list) => list.map((it, j) => (j === i ? { ...it, state: 'working' } : it)))
        try {
          const result = await addPdfFile(files[i])
          results.push(result)
          setItems((list) => list.map((it, j) => (j === i ? { ...it, state: result.status, bookId: result.book.id } : it)))
        } catch (err) {
          setItems((list) => list.map((it, j) => (j === i ? { ...it, state: 'error', message: err.message } : it)))
        }
      }
      setBusy(false)
      if (results.length) onDone?.(results)
      return results
    },
    [onDone]
  )

  const addSample = useCallback(async () => {
    setBusy(true)
    try {
      const res = await fetch(SAMPLE_URL)
      if (!res.ok) throw new Error('Could not load the sample book.')
      const blob = await res.blob()
      const file = new File([blob], SAMPLE_NAME, { type: 'application/pdf' })
      setBusy(false)
      return addFiles([file])
    } catch (err) {
      setBusy(false)
      setItems([{ key: 'sample', name: 'Sample book', state: 'error', message: err.message }])
      return []
    }
  }, [addFiles])

  return { items, busy, addFiles, addSample, reset: () => setItems([]) }
}

const STATE_TEXT = {
  waiting: 'Waiting…',
  working: 'Adding…',
  added: 'Added',
  reconnected: 'Reconnected to your notes',
  duplicate: 'Already on your shelf',
}

export function AddList({ items }) {
  if (!items.length) return null
  return (
    <ul className="add-list" aria-live="polite">
      {items.map((it) => (
        <li key={it.key} className="add-item">
          <span className="add-item-name" title={it.name}>
            {it.name}
            {it.size > LARGE_FILE_BYTES && it.state === 'working' && (
              <span className="caption"> · Large book ({formatBytes(it.size)}), this can take a few seconds</span>
            )}
          </span>
          {it.state === 'error' ? (
            <span className="err">{it.message || 'Could not add this file.'}</span>
          ) : (
            <span className={['added', 'reconnected', 'duplicate'].includes(it.state) ? 'ok' : 'caption'}>
              {['added', 'reconnected'].includes(it.state) && <Check size={14} style={{ verticalAlign: -2, marginRight: 4 }} />}
              {STATE_TEXT[it.state]}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

// Drag-and-drop area with a file picker and (where the browser allows) a
// folder picker, for "drag in your lost PDFs".
export function DropZone({ onFiles, busy, children, compact = false }) {
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef(null)
  const folderRef = useRef(null)
  const depth = useRef(0)

  return (
    <div
      className={`dropzone${dragging ? ' dragging' : ''}`}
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
        e.preventDefault()
        depth.current = 0
        setDragging(false)
        if (!busy) onFiles(e.dataTransfer.files)
      }}
    >
      <Upload size={compact ? 24 : 32} color="var(--color-action)" aria-hidden />
      <strong style={{ fontSize: compact ? '1rem' : '1.125rem' }}>Drop your PDFs here</strong>
      <span className="meta">They stay on this device. Only your notes and progress sync to your account.</span>
      <div className="dropzone-actions">
        <button type="button" className="btn btn-primary" onClick={() => fileRef.current?.click()} disabled={busy}>
          Choose PDFs
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => folderRef.current?.click()} disabled={busy}>
          <FolderOpen size={18} aria-hidden /> Add a folder
        </button>
        {children}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          onFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        ref={folderRef}
        type="file"
        // Folder picking: supported by Chrome, Edge, Firefox and Safari on desktop.
        webkitdirectory=""
        directory=""
        multiple
        hidden
        onChange={(e) => {
          onFiles(e.target.files)
          e.target.value = ''
        }}
      />
    </div>
  )
}

export function AddPdfsDialog({ onClose, onAdded }) {
  const { items, busy, addFiles } = useAddPdfs({ onDone: onAdded })
  const done = items.length > 0 && !busy
  return (
    <Dialog title="Add PDFs" onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <DropZone onFiles={addFiles} busy={busy} compact />
        <AddList items={items} />
        {done && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        )}
      </div>
    </Dialog>
  )
}
