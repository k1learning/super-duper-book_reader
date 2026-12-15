// Copies the PDF.js worker that matches the installed pdfjs-dist into
// public/, so the browser can load it as a real Web Worker (parsing PDFs on
// the main thread freezes the page on big books). Runs after npm install and
// before every build, so the worker never drifts from the library version.
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
const pdfjsDir = path.dirname(require.resolve('pdfjs-dist/package.json', { paths: [require.resolve('react-pdf')] }))
const src = path.join(pdfjsDir, 'build', 'pdf.worker.min.mjs')
const destDir = path.join(process.cwd(), 'public')
mkdirSync(destDir, { recursive: true })
copyFileSync(src, path.join(destDir, 'pdf.worker.min.mjs'))
console.log('Copied PDF.js worker to public/pdf.worker.min.mjs')
