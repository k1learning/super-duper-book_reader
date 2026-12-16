// Shelf sections: genre chips filter the shelf, "Genre" sort groups it, and
// a reader can pick a book's genres by hand (which Bookwise then keeps).
// Runs after onboarding.e2e.cjs against the same build and mock.

const { chromium } = require('playwright')
const { cookie } = require('./session.cjs')

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const MOCK = process.env.MOCK_URL || 'http://127.0.0.1:54321'
const USER_ID = '11111111-1111-4111-8111-111111111111'

let failures = 0
function check(ok, label) {
  console.log(`${ok ? '  ✓' : '  ✗'} ${label}`)
  if (!ok) failures++
}

const book = (n, title, genres, genre_source) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  user_id: USER_ID,
  title,
  author: null,
  fingerprint: String(n).repeat(64),
  total_pages: 10,
  current_page: 1,
  status: 'To Read',
  genres,
  genre_source,
  added_at: new Date(Date.now() - n * 1000).toISOString(),
})

;(async () => {
  console.log('\nShelf genres')
  await fetch(`${MOCK}/__meta`, { method: 'POST', body: JSON.stringify({ full_name: 'Test Reader', display_name: 'Maya' }) })
  await fetch(`${MOCK}/__set`, {
    method: 'POST',
    body: JSON.stringify({
      books: [
        book(1, 'Our Mutual Friend', ['Fiction'], 'auto'),
        book(2, 'Meditations', ['Philosophy'], 'auto'),
        book(3, 'The Alchemist', ['Fiction', 'Philosophy'], 'manual'),
        book(4, 'Mystery Notes', [], 'auto'),
      ],
      notes: [],
      reading_sessions: [],
    }),
  })
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await context.addCookies([{ ...cookie, domain: new URL(BASE).hostname }])
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(String(e)))
  const titles = () => page.locator('.book-card-title').allTextContents()

  try {
    await page.goto(BASE + '/', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Shelf' }).first().click()
    const genreRow = page.getByRole('group', { name: 'Filter by genre' })
    await genreRow.waitFor({ timeout: 15000 })
    const chips = (await genreRow.getByRole('button').allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim())
    check(JSON.stringify(chips) === JSON.stringify(['All genres', 'Fiction 2', 'Philosophy 2', 'Unsorted 1']), `genre chips with counts (${chips.join(', ')})`)

    await genreRow.getByRole('button', { name: /^Philosophy/ }).click()
    const phil = (await titles()).sort()
    check(JSON.stringify(phil) === JSON.stringify(['Meditations', 'The Alchemist']), `Philosophy shows only its books (${phil.join(', ')})`)
    await genreRow.getByRole('button', { name: /^Unsorted/ }).click()
    check(JSON.stringify(await titles()) === JSON.stringify(['Mystery Notes']), 'Unsorted shows books without a genre')
    await genreRow.getByRole('button', { name: 'All genres' }).click()

    await page.selectOption('#shelf-sort', 'genre')
    const groups = await page.locator('.genre-group-title').allTextContents()
    check(groups.map((g) => g.replace(/\s*\d+$/, '').trim()).join(',') === 'Fiction,Philosophy,Unsorted', `Genre sort groups the shelf (${groups.join(' / ')})`)

    // Pick a genre by hand on the book page.
    await page.locator('.book-card', { hasText: 'Mystery Notes' }).getByRole('button', { name: /open book page/ }).click()
    await page.getByRole('button', { name: 'Change' }).click()
    await page.getByRole('group', { name: 'Genres' }).getByRole('button', { name: 'History' }).click()
    await page.getByRole('button', { name: 'Save genres' }).click()
    await page.locator('.book-genres .chip', { hasText: 'History' }).waitFor({ timeout: 10000 })
    const dump = await (await fetch(`${MOCK}/__dump`)).json()
    const saved = dump.books.find((b) => b.title === 'Mystery Notes')
    check(JSON.stringify(saved.genres) === '["History"]' && saved.genre_source === 'manual', `hand-picked genre is saved as manual (${JSON.stringify(saved.genres)}, ${saved.genre_source})`)
    check(pageErrors.length === 0, `no uncaught page errors${pageErrors.length ? ': ' + pageErrors.join(' | ') : ''}`)
  } catch (err) {
    check(false, `run crashed: ${err.message.split('\n')[0]}`)
    await page.screenshot({ path: `${__dirname}/failure-genres.png` }).catch(() => {})
  } finally {
    await browser.close()
  }
  console.log(failures ? `\n${failures} genre check(s) failed` : '\nAll genre checks passed')
  process.exit(failures ? 1 : 0)
})()
