'use client'

// Everything Bookwise does with the reader's own PDF files, on their device.
// Nothing in this module talks to the server.

export const LARGE_FILE_BYTES = 50 * 1024 * 1024
export const MAX_FILE_BYTES = 1024 * 1024 * 1024 // 1 GB: beyond this, browser storage is unreliable
const EDGE_BYTES = 1024 * 1024

// See public/pdf.worker.compat.mjs: polyfills, then the real PDF.js worker.
export const WORKER_SRC = '/pdf.worker.compat.mjs'

let pdfjsPromise = null
// PDF.js is only loaded when a PDF is actually added or opened, never on the
// shelf, so Home stays light.
export function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('react-pdf').then(({ pdfjs }) => {
      pdfjs.GlobalWorkerOptions.workerSrc = WORKER_SRC
      return pdfjs
    })
  }
  return pdfjsPromise
}

// Real PDFs start with "%PDF-" within the first 1 KB.
export async function looksLikePdf(file) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  const text = String.fromCharCode(...head)
  return text.includes('%PDF-')
}

// The files in a drop, including everything inside dropped folders (which
// `dataTransfer.files` only lists as an unreadable entry with no type).
// Entries must be collected before the first await: the browser empties the
// DataTransfer as soon as the drop event is over.
export async function filesFromDrop(dataTransfer) {
  const plain = Array.from(dataTransfer.files || [])
  const entries = Array.from(dataTransfer.items || [])
    .map((item) => item.webkitGetAsEntry?.())
    .filter(Boolean)
  if (!entries.some((e) => e.isDirectory)) return plain
  const out = []
  const walk = async (entry) => {
    if (entry.isFile) {
      out.push(await new Promise((resolve, reject) => entry.file(resolve, reject)))
      return
    }
    const reader = entry.createReader()
    // readEntries returns at most 100 at a time; an empty batch is the end.
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))
      if (!batch.length) return
      for (const child of batch) await walk(child).catch(() => {})
    }
  }
  for (const entry of entries) await walk(entry).catch(() => {})
  return out
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

// SHA-256 of the first and last 1 MB plus the file size. Hashing a whole
// 200 MB scan on an old laptop is too slow, and this is enough to tell one
// file from another and to recognise the same file on a new device.
export async function fingerprintFile(file) {
  const first = await file.slice(0, EDGE_BYTES).arrayBuffer()
  const last = file.size > EDGE_BYTES ? await file.slice(Math.max(EDGE_BYTES, file.size - EDGE_BYTES)).arrayBuffer() : new ArrayBuffer(0)
  const size = new TextEncoder().encode(`:${file.size}`)
  const joined = new Uint8Array(first.byteLength + last.byteLength + size.byteLength)
  joined.set(new Uint8Array(first), 0)
  joined.set(new Uint8Array(last), first.byteLength)
  joined.set(size, first.byteLength + last.byteLength)
  return toHex(await crypto.subtle.digest('SHA-256', joined))
}

// "the_lean-startup (2).pdf" → "The lean startup"
export function titleFromFileName(name) {
  const base = String(name || 'Untitled')
    .replace(/\.pdf$/i, '')
    .replace(/\s*\(\d+\)$/, '')
    .replace(/[_]+/g, ' ')
    // "research-paper" → "research paper"; a spaced " - " stays a separator.
    .replace(/(?<=\S)-+(?=\S)/g, ' ')
    .replace(/\s+-+\s+/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!base) return 'Untitled'
  return base.charAt(0).toUpperCase() + base.slice(1)
}

function usableMetadataTitle(value) {
  const t = String(value || '').trim()
  if (t.length < 3 || t.length > 200) return null
  // Common junk: "Microsoft Word - draft.docx", "untitled", file paths.
  if (/^(untitled|document|microsoft word|title)\b/i.test(t)) return null
  if (/\.(docx?|pdf|indd|tex)$/i.test(t) || /[\\/]/.test(t)) return null
  return t
}

// Reads page count, title, author and a small cover from page 1.
// Returns { pages, title, author, thumb, passwordProtected }.
export async function inspectPdf(file) {
  const pdfjs = await loadPdfjs()
  const out = { pages: 0, title: null, author: null, thumb: null, passwordProtected: false }
  let doc = null
  try {
    const data = new Uint8Array(await file.arrayBuffer())
    doc = await pdfjs.getDocument({ data }).promise
  } catch (err) {
    if (err?.name === 'PasswordException') {
      out.passwordProtected = true
      return out
    }
    throw err
  }
  try {
    out.pages = doc.numPages
    try {
      const { info } = await doc.getMetadata()
      out.title = usableMetadataTitle(info?.Title)
      const author = String(info?.Author || '').trim()
      out.author = author && author.length <= 200 ? author : null
    } catch {
      // Metadata is optional.
    }
    try {
      const page = await doc.getPage(1)
      const base = page.getViewport({ scale: 1 })
      const scale = 240 / base.width
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
      out.thumb = canvas.toDataURL('image/jpeg', 0.75)
    } catch {
      // No cover is fine.
    }
    return out
  } finally {
    doc.destroy()
  }
}

// Asks the browser not to evict Bookwise's storage. Granted silently based
// on engagement in Chrome and Safari; Firefox may show a prompt.
export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true
    if (navigator.storage?.persist) return await navigator.storage.persist()
  } catch {
    // ignore
  }
  return false
}

export async function estimateStorage() {
  try {
    if (navigator.storage?.estimate) return await navigator.storage.estimate()
  } catch {
    // ignore
  }
  return null
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`
}
