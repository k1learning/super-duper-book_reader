// Post-deploy smoke test: checks that a live Bookwise deployment can open a
// PDF, in a current browser and in an older one (no Promise.withResolvers).
// It needs no account: it loads PDF.js from this repo's node_modules into a
// page on the deployed site and points it at the deployed worker and sample.
//
// Usage: node e2e/smoke-deployed.cjs https://super-duper-book-reader.vercel.app

const path = require('path')
const { chromium } = require('playwright')
const { simulateOlderBrowser } = require('./old-browser.cjs')

const BASE = (process.argv[2] || process.env.BASE_URL || '').replace(/\/$/, '')
if (!BASE) {
  console.error('Pass the deployment URL.')
  process.exit(2)
}
const PDFJS_LIB = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'build', 'pdf.min.mjs')
let failures = 0
const check = (ok, label) => {
  console.log(`${ok ? '  ✓' : '  ✗'} ${label}`)
  if (!ok) failures++
}

async function httpChecks() {
  console.log(`HTTP checks on ${BASE}`)
  for (const file of ['/pdf.worker.compat.mjs', '/pdf.worker.polyfills.mjs', '/pdf.worker.min.mjs']) {
    const res = await fetch(BASE + file)
    const type = res.headers.get('content-type') || ''
    check(res.ok && /javascript/.test(type), `${file} → ${res.status} ${type}`)
  }
  const sample = await fetch(BASE + '/sample/reading-with-bookwise.pdf')
  const head = Buffer.from(await sample.arrayBuffer()).subarray(0, 5).toString()
  check(sample.ok && head === '%PDF-', `sample PDF → ${sample.status}, starts with ${JSON.stringify(head)}`)
  const login = await fetch(BASE + '/login')
  check(login.ok, `/login → ${login.status}`)
}

async function openSample(label, older) {
  console.log(`\nOpen the sample PDF, ${label}`)
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  const context = await browser.newContext()
  if (older) await simulateOlderBrowser(context)
  await context.route('**/__smoke/pdf.min.mjs', (route) => route.fulfill({ path: PDFJS_LIB, contentType: 'text/javascript' }))
  const page = await context.newPage()
  try {
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
    const result = await page.evaluate(async () => {
      const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timed out after 30 s')), 30000))
      try {
        // The app polyfills the page itself (app/polyfill.js); do the same here.
        await import('/pdf.worker.polyfills.mjs')
        const pdfjs = await import('/__smoke/pdf.min.mjs')
        pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.compat.mjs'
        const doc = await Promise.race([pdfjs.getDocument('/sample/reading-with-bookwise.pdf').promise, timeout])
        const pageOne = await doc.getPage(1)
        const viewport = pageOne.getViewport({ scale: 0.5 })
        const canvas = document.createElement('canvas')
        canvas.width = viewport.width
        canvas.height = viewport.height
        await Promise.race([pageOne.render({ canvasContext: canvas.getContext('2d'), viewport }).promise, timeout])
        return { pages: doc.numPages }
      } catch (err) {
        return { error: `${err.name}: ${err.message}` }
      }
    })
    check(!result.error && result.pages > 0, result.error || `opened and rendered page 1 of ${result.pages}`)
  } finally {
    await browser.close()
  }
}

;(async () => {
  await httpChecks()
  await openSample('current browser', false)
  await openSample('older browser (no Promise.withResolvers)', true)
  console.log(failures ? `\n${failures} check(s) failed` : '\nDeployment smoke test passed')
  process.exit(failures ? 1 : 0)
})()
