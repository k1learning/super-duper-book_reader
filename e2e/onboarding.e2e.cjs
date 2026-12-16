// End-to-end check of the first-run path: sign in → add a folder of real,
// varied PDFs → see progress right away → books land on the shelf → read one.
//
// It runs against the production build (`next build && next start`) with a
// small in-memory Supabase stand-in (e2e/mock-supabase.cjs), in two browsers:
//   modern  – today's Chromium
//   older   – Chromium with Promise.withResolvers removed from the page and
//             from the PDF worker, like Safari < 17.4 or Chrome < 119. This is
//             the case that broke every import in December 2026.
//
// Usage: node e2e/onboarding.e2e.cjs   (app on :3000, mock on :54321)
// Env:   BASE_URL, MOCK_URL, CHROMIUM_PATH (optional browser binary)

const path = require('path')
const { chromium } = require('playwright')
const { cookie } = require('./session.cjs')
const { simulateOlderBrowser } = require('./old-browser.cjs')

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const MOCK = process.env.MOCK_URL || 'http://127.0.0.1:54321'
const LIBRARY = path.join(__dirname, 'fixtures', 'library')

// What each fixture must end up as. "either" = the import must finish, and
// whichever way it lands is fine (PDF.js can sometimes recover a cut-off file).
const EXPECT = {
  'Research paper': 'added', // research-paper.pdf, 14 pages
  'Alpha Transparency Test': 'added', // images-and-transparency.pdf; title from metadata
  'Encrypted no password': 'added',
  'Needs password': 'added',
  'Cut off download': 'either',
  'not-really-a-pdf': 'error',
}

let failures = 0
function check(ok, label) {
  console.log(`${ok ? '  ✓' : '  ✗'} ${label}`)
  if (!ok) failures++
}

async function resetDb() {
  await fetch(`${MOCK}/__meta`, { method: 'POST', body: JSON.stringify({ full_name: 'Test Reader' }) })
  await fetch(`${MOCK}/__set`, {
    method: 'POST',
    body: JSON.stringify({ books: [], notes: [], reading_sessions: [] }),
  })
}

function inViewport(box, vp) {
  return box && box.y >= 0 && box.y + Math.min(box.height, 40) <= vp.height && box.x >= 0 && box.x < vp.width
}

async function run(name, { older = false, viewport = { width: 1280, height: 800 } } = {}) {
  console.log(`\n${name}`)
  await resetDb()
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
  )
  const context = await browser.newContext({ viewport })
  await context.addCookies([{ ...cookie, domain: new URL(BASE).hostname }])
  if (older) await simulateOlderBrowser(context)
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(String(e)))
  page.on('dialog', (d) => d.dismiss()) // never let a native prompt hang the run

  try {
    await page.goto(BASE + '/', { waitUntil: 'networkidle' })
    // 0. A new reader is asked what to call them, prefilled from sign-in.
    const nameInput = page.getByLabel('Your name')
    await nameInput.waitFor({ timeout: 15000 })
    check((await nameInput.inputValue()) === 'Test', 'name step is prefilled with the first name from sign-in')
    await nameInput.fill('Maya')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByText('Welcome to Bookwise, Maya').waitFor({ timeout: 15000 })
    check(true, 'the welcome screen greets the reader by name')
    // The name is saved to the account, so a reload doesn't ask again.
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByText('Welcome to Bookwise, Maya').waitFor({ timeout: 15000 })
    check(!(await page.getByLabel('Your name').count()), 'the name step is not shown again after reload')

    // 1. Add a whole folder, the way the user did.
    await page.setInputFiles('input[webkitdirectory]', LIBRARY)

    // 2. Progress must be on screen at once, without scrolling.
    const progress = page.locator('.dropzone-progress, .import-panel').first()
    await progress.waitFor({ state: 'visible', timeout: 1500 })
    check(inViewport(await progress.boundingBox(), viewport), 'import progress is visible without scrolling')

    // 3. Every file reaches an end state; none hangs.
    await page.locator('.import-panel.done').waitFor({ timeout: 90000 })
    const rows = await page.locator('.import-panel .job-row').evaluateAll((els) =>
      els.map((el) => ({
        state: el.className.replace('job-row', '').trim(),
        title: el.querySelector('.job-name')?.textContent.trim(),
        label: el.querySelector('.job-state')?.textContent.trim(),
      }))
    )
    console.log('    rows:', JSON.stringify(rows))
    check(!rows.some((r) => /reading-list/.test(r.title)), 'non-PDF files in the folder are skipped quietly')
    for (const [title, want] of Object.entries(EXPECT)) {
      const row = rows.find((r) => r.title === title)
      const ok =
        row &&
        (want === 'either'
          ? ['added', 'error'].includes(row.state)
          : want === 'added'
            ? ['added', 'reconnected'].includes(row.state)
            : row.state === want)
      check(ok, `${title}: expected ${want}, got ${row ? `${row.state} (${row.label})` : 'no row'}`)
    }

    // 4. PDF.js really parsed the files (page count and cover), so the worker works.
    await page.locator('.import-panel').getByRole('button', { name: 'View your shelf' }).click()
    await page.getByText('14 pages').first().waitFor({ timeout: 10000 }).catch(() => {})
    check(await page.getByText('14 pages').first().isVisible(), 'page count was read from the research paper')

    // 5. Open it and see a rendered page.
    const card = page.locator('.book-card', { has: page.locator('.book-card-title', { hasText: /^Research paper$/ }) })
    await card.locator('.book-card-row button').click()
    const rendered = await page
      .locator('.react-pdf__Page canvas')
      .first()
      .waitFor({ timeout: 30000 })
      .then(() => true)
      .catch(() => false)
    check(rendered, 'the reader renders the first page')
    check(!(await page.getByText('Something went wrong').count()), 'the reader shows no error')

    // 6. Back on Home, the greeting uses the name.
    await page.locator('.reader').getByRole('button', { name: 'Back' }).click()
    await page.getByRole('button', { name: 'Home' }).first().click()
    const greeting = await page.locator('.home-greeting').textContent({ timeout: 15000 }).catch(() => '')
    check(/^Good (morning|afternoon|evening), Maya$/.test(greeting), `Home greets by name (${greeting || (await page.locator('body').innerText()).slice(0, 400).replace(/\n/g, ' | ')})`)
    check(pageErrors.length === 0, `no uncaught page errors${pageErrors.length ? ': ' + pageErrors.join(' | ') : ''}`)
  } catch (err) {
    check(false, `run crashed: ${err.message.split('\n')[0]}`)
    await page.screenshot({ path: path.join(__dirname, `failure-${name.replace(/\W+/g, '-')}.png`) }).catch(() => {})
  } finally {
    await browser.close()
  }
}

;(async () => {
  if (!process.env.ONLY_OLDER) await run('Modern browser, desktop')
  await run('Older browser (no Promise.withResolvers), desktop', { older: true })
  if (process.env.ONLY_OLDER) process.exit(failures ? 1 : 0)
  await run('Modern browser, phone', { viewport: { width: 390, height: 844 } })
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll onboarding checks passed')
  process.exit(failures ? 1 : 0)
})()
