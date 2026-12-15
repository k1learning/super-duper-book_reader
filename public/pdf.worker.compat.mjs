// The worker Bookwise actually loads. ES modules run their imports in order,
// so the polyfills are in place before PDF.js starts. pdf.worker.min.mjs is
// copied from pdfjs-dist by scripts/copy-pdf-worker.mjs and starts listening
// for the page as soon as it's evaluated.
import './pdf.worker.polyfills.mjs'
import './pdf.worker.min.mjs'
