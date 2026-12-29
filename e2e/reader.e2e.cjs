// The reader itself: type a page number to jump, keep your place when you
// look up a note, short pages (slides), odd-sized pages, password PDFs, and
// adding books by dropping a folder or the same file twice.
// Runs against the same build and mock as onboarding.e2e.cjs.

const fs = require('fs')
const os = require('os')
const path = require('path')
const { chromium } = require('playwright')
const { cookie } = require('./session.cjs')

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const MOCK = process.env.MOCK_URL || 'http://127.0.0.1:54321'
// ONLY="chapters" runs just the scenarios whose name contains it.
const SHOTS = process.env.SHOTS_DIR // optional: save screenshots here
const PROTECTED = path.join(__dirname, 'fixtures', 'library', 'needs-password.pdf') // password: secret

let failures = 0
function check(ok, label) {
  console.log(`${ok ? '  ✓' : '  ✗'} ${label}`)
  if (!ok) failures++
}

// A minimal PDF: one [width, height] per page, each showing its number.
// `headings` ({ page: [lines] }) replaces the text at the top of a page.
function makePdf(name, sizes, headings = {}, { blank = false } = {}) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  const kids = []
  sizes.forEach(([w, h], i) => {
    const heading = (headings[i + 1] || []).map((l) => `(${l}) Tj 0 -50 Td`).join(' ')
    const text = blank ? '0 0 10 10 re f' : heading ? `BT /F1 24 Tf 40 ${h - 80} Td ${heading} (It was a quiet morning.) Tj ET` : `BT /F1 40 Tf 40 ${h - 80} Td (Page ${i + 1}) Tj 0 ${140 - h} Td (End of page ${i + 1}) Tj ET`
    objs.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`)
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${objs.length} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`)
    kids.push(`${objs.length} 0 R`)
  })
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`
  let out = '%PDF-1.4\n'
  const offsets = objs.map((o, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(out, 'latin1') }
}

const portrait = [600, 850]
const NOVEL = makePdf('novel.pdf', Array.from({ length: 60 }, (_, i) => (i === 0 ? [850, 600] : i === 19 ? [600, 1700] : portrait)))
const SLIDES = makePdf('slides.pdf', Array.from({ length: 12 }, () => [960, 540]))

const OMF = makePdf('our-mutual-friend.pdf', Array.from({ length: 80 }, () => portrait), {
  2: ['CONTENTS', 'CHAPTER I. On the Look Out', 'CHAPTER II. The Man', 'CHAPTER III. Another Man'],
  5: ['BOOK THE FIRST.', 'THE CUP AND THE LIP.', 'CHAPTER I.', 'ON THE LOOK OUT.'],
  20: ['CHAPTER II.', 'THE MAN FROM SOMEWHERE.'],
  40: ['BOOK THE SECOND.', 'BIRDS OF A FEATHER.', 'CHAPTER I.', 'OF AN EDUCATIONAL CHARACTER.'],
  60: ['CHAPTER II.', 'STILL EDUCATIONAL.'],
})
const SCAN = makePdf('scan.pdf', Array.from({ length: 30 }, () => portrait), {}, { blank: true })

const dump = async () => (await fetch(`${MOCK}/__dump`)).json()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 8000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await sleep(150)
  }
}

async function scenario(name, viewport, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return
  console.log(`\n${name}`)
  await fetch(`${MOCK}/__meta`, { method: 'POST', body: JSON.stringify({ full_name: 'Test Reader', display_name: 'Maya' }) })
  await fetch(`${MOCK}/__set`, { method: 'POST', body: JSON.stringify({ books: [], notes: [], reading_sessions: [] }) })
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 500 })
  await context.addCookies([{ ...cookie, domain: new URL(BASE).hostname }])
  const page = await context.newPage()
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(String(e)))
  try {
    await page.goto(BASE + '/', { waitUntil: 'networkidle' })
    await page.locator('.dropzone').waitFor({ timeout: 15000 })
    await fn(page, context)
    check(pageErrors.length === 0, `no uncaught page errors${pageErrors.length ? ': ' + pageErrors.join(' | ') : ''}`)
  } catch (err) {
    check(false, `run crashed: ${err.message.split('\n')[0]}`)
    await page.screenshot({ path: path.join(__dirname, `failure-${name.replace(/\W+/g, '-')}.png`) }).catch(() => {})
  } finally {
    await browser.close()
  }
}

const addFile = (page, file) => page.setInputFiles('.dropzone input[accept]', file)
const topBox = (page) => page.getByLabel('Go to page', { exact: true })
const barBox = (page) => page.getByLabel('Go to page (bottom bar)')
const shown = async (page) => Number(await topBox(page).inputValue())
const savedPage = async (title) => (await dump()).books.find((b) => b.title === title)?.current_page
const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, name) }) : null)
// Is this page's top edge at the top of the reading area?
const atTop = (page, n) =>
  page.evaluate((p) => {
    const el = document.querySelector(`.reader-page[data-page="${p}"]`)
    const box = document.querySelector('.reader-pages')
    return Boolean(el) && Math.abs(el.getBoundingClientRect().top - box.getBoundingClientRect().top) < 24
  }, n)

;(async () => {
  await scenario('Jump to a page, desktop', { width: 1280, height: 800 }, async (page) => {
    await addFile(page, NOVEL)
    await topBox(page).waitFor({ timeout: 30000 })
    await page.locator('.react-pdf__Page canvas').first().waitFor({ timeout: 15000 })

    await topBox(page).click()
    await sleep(100)
    await page.keyboard.type('42')
    await shot(page, 'jump-typing-desktop.png')
    await page.keyboard.press('Enter')
    check((await until(() => atTop(page, 42))) && (await shown(page)) === 42, 'typing 42 at the top left opens page 42')
    check((await barBox(page).inputValue()) === '42', 'the bottom bar shows page 42 too')
    check(await until(async () => (await savedPage('Novel')) === 42), 'page 42 is saved as the reading place')
    await page.locator('.reader-page[data-page="42"] canvas').waitFor()
    await sleep(300)
    await shot(page, 'jump-done-desktop.png')

    await page.getByRole('button', { name: 'Back to page 1' }).click()
    check((await until(() => atTop(page, 1))) && (await shown(page)) === 1, '"Back to page 1" returns to where the jump started')

    await barBox(page).click()
    await sleep(100)
    await page.keyboard.type('15')
    await page.keyboard.press('Enter')
    check((await until(() => atTop(page, 15))) && (await shown(page)) === 15, 'typing 15 in the bottom bar opens page 15')

    await topBox(page).fill('30')
    await page.keyboard.press('Escape')
    check((await shown(page)) === 15 && (await page.locator('.reader').count()) === 1, 'Esc cancels the edit and keeps the book open')
    await topBox(page).fill('')
    await page.keyboard.press('Enter')
    check((await shown(page)) === 15, 'an empty box changes nothing')

    await page.keyboard.press('ArrowRight')
    check((await until(async () => (await shown(page)) === 16)), 'arrow keys still turn pages after a jump')

    // Keeping the spot when the layout changes.
    await page.locator('.reader-pages').evaluate((n) => n.scrollBy(0, 400))
    await sleep(200)
    const spot = () => page.evaluate(() => {
      const el = document.querySelector('.reader-page[data-page="16"]').getBoundingClientRect()
      return (document.querySelector('.reader-pages').getBoundingClientRect().top - el.top) / el.height
    })
    const before = await spot()
    await page.getByRole('button', { name: 'Zoom in' }).click()
    await sleep(300)
    check(before > 0.2 && Math.abs((await spot()) - before) < 0.03, 'zooming keeps the same spot on the page')
    await page.getByRole('button', { name: 'Fit width' }).click()

    // A page taller than the rest is scaled to fit, not cut off.
    await topBox(page).fill('20')
    await page.keyboard.press('Enter')
    const fits = await until(() => page.evaluate(() => {
      const el = document.querySelector('.reader-page[data-page="20"]')
      const c = el?.querySelector('canvas')
      return Boolean(c) && c.getBoundingClientRect().height <= el.getBoundingClientRect().height + 1
    }))
    check(fits, 'a page taller than the others is shown whole')

    // Past the end → the last page, which finishes the book; going back reopens it.
    await topBox(page).fill('999')
    await page.keyboard.press('Enter')
    check((await until(async () => (await shown(page)) === 60)), '999 goes to the last page')
    const status = async (want) => until(async () => (await dump()).books[0].status === want)
    check(await status('Read'), 'reaching the last page marks the book finished')
    await topBox(page).fill('50')
    await page.keyboard.press('Enter')
    check(await status('In Progress'), 'going back in the same sitting puts it back to Reading')

    // Looking up a note keeps the saved place.
    if (!(await page.locator('.reader-notes.open').count())) await page.getByRole('button', { name: /^Notes/ }).click()
    await topBox(page).fill('5')
    await page.keyboard.press('Enter')
    await until(async () => (await savedPage('Novel')) === 5)
    await page.locator('#note-compose').fill('A note on five')
    await page.getByRole('button', { name: 'Save note' }).click()
    await page.locator('.note-item').waitFor()
    await topBox(page).fill('50')
    await page.keyboard.press('Enter')
    await until(async () => (await savedPage('Novel')) === 50)
    await page.locator('.note-item-page').click()
    check(await until(() => atTop(page, 5)), 'clicking a note opens its page')
    await sleep(1500)
    check((await savedPage('Novel')) === 50, 'the saved place is still page 50')
    await page.getByRole('button', { name: 'Back to page 50' }).click()
    check((await until(() => atTop(page, 50))), 'and one click goes back to it')
  })

  await scenario('Slides on a phone', { width: 390, height: 844 }, async (page) => {
    await addFile(page, SLIDES)
    await topBox(page).waitFor({ timeout: 30000 })
    await barBox(page).click()
    await sleep(100)
    await page.keyboard.type('6')
    await shot(page, 'jump-typing-phone.png')
    await page.keyboard.press('Enter')
    check((await until(() => atTop(page, 6))) && (await shown(page)) === 6, 'typing 6 lands on slide 6')
    const overflow = await page.locator('.reader-bar').evaluate((n) => n.scrollWidth - n.clientWidth)
    check(overflow <= 0, 'the bottom bar fits the screen')
    await until(async () => (await savedPage('Slides')) === 6)
    await page.getByRole('button', { name: 'Previous page' }).click()
    check((await until(() => atTop(page, 5))) && (await shown(page)) === 5, 'Previous goes back exactly one slide')
    await until(async () => (await savedPage('Slides')) === 5)
    await page.reload({ waitUntil: 'networkidle' })
    await topBox(page).waitFor({ timeout: 30000 })
    await sleep(1500)
    check((await shown(page)) === 5 && (await savedPage('Slides')) === 5, 'reopening stays on slide 5')
    for (let i = 0; i < 7; i++) await page.getByRole('button', { name: 'Next page' }).click()
    check((await shown(page)) === 12, 'Next reaches the last slide')
  })

  await scenario('Books and chapters', { width: 1280, height: 800 }, async (page) => {
    await addFile(page, OMF)
    await topBox(page).waitFor({ timeout: 30000 })
    await page.getByRole('button', { name: 'Contents' }).click()
    await page.locator('.contents-row').nth(5).waitFor({ timeout: 15000 }).catch(() => {})
    const rows = await page.locator('.contents-row').evaluateAll((els) => els.map((e) => `${e.classList.contains('book') ? 'B' : 'c'} ${[...e.querySelectorAll('.contents-open span')].map((s) => s.textContent).join(' @')}`))
    check(rows.join('|') === 'B Book The First: The Cup And The Lip @5|c Chapter I: On The Look Out @5|c Chapter II: The Man From Somewhere @20|B Book The Second: Birds Of A Feather @40|c Chapter I: Of An Educational Character @40|c Chapter II: Still Educational @60', `Books and chapters are found, the printed contents page is not (${rows.join('|')})`)
    check((await page.locator('.tick.book').count()) === 2 && (await page.locator('.tick.chapter').count()) === 4, 'the bottom bar shows a tick for each')
    await page.locator('.contents-open', { hasText: 'Book The Second' }).click()
    check((await until(() => atTop(page, 40))) && (await shown(page)) === 40, 'clicking a Book opens the page it starts on')
    check(/Chapter I: Of An Educational/.test(await page.locator('.reader-title').innerText()), 'the header names the chapter being read')

    // The markers themselves: click one (a few pixels off is fine) to go there.
    const clickMark = async (n, dx = 0) => {
      const t = await page.locator('.tick').nth(n).boundingBox()
      await page.mouse.move(t.x + t.width / 2 + dx, t.y + t.height / 2)
      if (n === 2) check(/^Chapter II: The Man From Somewhere · Page 20$/.test(await page.locator('.tick-label').innerText()), 'pointing at a marker names it')
      await page.mouse.down()
      await page.mouse.up()
    }
    await clickMark(2, 4)
    check((await until(() => atTop(page, 20))) && (await shown(page)) === 20, 'clicking a chapter marker opens its page')
    await clickMark(3)
    check((await until(() => atTop(page, 40))) && (await shown(page)) === 40, 'clicking a Book marker opens its page')
    await page.keyboard.press('ArrowRight')
    check(await until(async () => (await shown(page)) === 41), 'arrow keys work after clicking a marker')
    await page.locator('#page-slider').focus()
    await page.locator('#page-slider').click({ position: { x: 8, y: 8 } })
    check(await until(async () => (await shown(page)) <= 2), 'the bar itself still works as before')
    await clickMark(3)
    await until(() => atTop(page, 40))

    await page.getByRole('button', { name: 'Important: Chapter II: Still Educational' }).click()
    check((await page.locator('.tick.starred').count()) === 1, 'starring a chapter highlights its tick')
    await topBox(page).fill('70')
    await page.keyboard.press('Enter')
    await page.locator('#mark-title').fill('My own chapter')
    await page.getByRole('button', { name: 'Mark', exact: true }).click()
    await page.getByRole('button', { name: 'Remove mark: Chapter II: The Man From Somewhere' }).click()
    const slider = await page.locator('.reader-slider').boundingBox()
    await page.mouse.move(slider.x + slider.width * 0.76, slider.y + slider.height / 2)
    check(/Book The Second.*Chapter II.*Page/.test(await page.locator('.tick-label').innerText()), 'hovering the bar names the Book and chapter')
    await page.locator('.reader-page[data-page="70"] canvas').waitFor()
    await sleep(300)
    await shot(page, 'contents-desktop.png')

    await sleep(500)
    await page.reload({ waitUntil: 'networkidle' })
    await topBox(page).waitFor({ timeout: 30000 })
    await page.getByRole('button', { name: 'Contents' }).click()
    await page.locator('.contents-row').nth(5).waitFor({ timeout: 10000 }).catch(() => {})
    const names = await page.locator('.contents-open span:first-child').allTextContents()
    check(names.includes('My own chapter') && !names.some((n) => /From Somewhere/.test(n)) && (await page.locator('.contents-star.on').count()) === 1, 'own marks, stars and removals are still there after a reload')
  })

  await scenario('A scan with no text, on a phone', { width: 390, height: 844 }, async (page) => {
    await addFile(page, SCAN)
    await topBox(page).waitFor({ timeout: 30000 })
    await topBox(page).fill('12')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Contents' }).click()
    check(await page.getByText('scan without readable text').waitFor({ timeout: 10000 }).then(() => true, () => false), 'it says why no chapters were found')
    await page.locator('#mark-title').fill('Part two')
    await page.locator('#mark-kind').selectOption('book')
    await page.getByRole('button', { name: 'Mark', exact: true }).click()
    check((await page.locator('.contents-row.book').innerText()).includes('Part two') && (await page.locator('.tick.book').count()) === 1, 'a Book can be marked by hand')
    await shot(page, 'contents-phone.png')
    await page.getByRole('button', { name: 'Close contents' }).click()
    await topBox(page).fill('25')
    await page.keyboard.press('Enter')
    await until(() => atTop(page, 25))
    const mark = await page.locator('.tick.book').boundingBox()
    await page.touchscreen.tap(mark.x + 12, mark.y + 2)
    check((await until(() => atTop(page, 12))) && (await shown(page)) === 12, 'tapping near a marker opens its page')
    const width = await page.evaluate(() => document.documentElement.scrollWidth)
    check(width <= 390, 'nothing runs off the screen')
    await shot(page, 'reader-phone.png')
  })

  await scenario('Password-protected PDF', { width: 1280, height: 800 }, async (page) => {
    await addFile(page, PROTECTED)
    const input = page.getByLabel('PDF password')
    const asked = await input.waitFor({ timeout: 20000 }).then(() => true, () => false)
    check(asked, 'the reader asks for the password')
    if (!asked) return
    await input.fill('wrong')
    await page.getByRole('button', { name: 'Open', exact: true }).click()
    await page.getByText('That password didn’t work').waitFor({ timeout: 10000 })
    check(true, 'a wrong password can be tried again')
    await input.fill('secret')
    await page.getByRole('button', { name: 'Open', exact: true }).click()
    await page.locator('.react-pdf__Page canvas').first().waitFor({ timeout: 15000 })
    check(true, 'the right password opens the book')
  })

  await scenario('Dropping a folder, with the same book twice', { width: 1280, height: 800 }, async (page, context) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookwise-'))
    const folder = path.join(dir, 'My books')
    fs.mkdirSync(path.join(folder, 'inner'), { recursive: true })
    fs.writeFileSync(path.join(folder, 'novel.pdf'), NOVEL.buffer)
    fs.writeFileSync(path.join(folder, 'novel (1).pdf'), NOVEL.buffer)
    fs.writeFileSync(path.join(folder, 'inner', 'slides.pdf'), SLIDES.buffer)
    const box = await page.locator('.dropzone').boundingBox()
    const at = { x: box.x + 30, y: box.y + 30 }
    const cdp = await context.newCDPSession(page)
    const data = { items: [], files: [folder], dragOperationsMask: 1 }
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...at, data })
    await page.locator('.import-panel.done').waitFor({ timeout: 30000 })
    check((await page.locator('.window-drop').count()) === 0, 'the "Drop to add" overlay goes away')
    const states = await page.locator('.import-panel .job-row').evaluateAll((els) => els.map((e) => e.className.replace('job-row', '').trim()).sort())
    check(states.join() === 'added,added,duplicate', `both books added, the copy recognised (${states})`)
    check((await dump()).books.length === 2, 'the shelf has two books, not three')
    fs.rmSync(dir, { recursive: true, force: true })
  })

  await scenario('Offline notes and quick deletes', { width: 1280, height: 800 }, async (page, context) => {
    await page.setInputFiles('.dropzone input[accept]', Array.from({ length: 5 }, (_, i) => makePdf(`book-${i + 1}.pdf`, Array.from({ length: i + 2 }, () => portrait))))
    await page.locator('.import-panel.done').waitFor({ timeout: 30000 })
    await page.locator('.import-panel').getByRole('button', { name: 'View your shelf' }).click()
    await page.locator('.book-card').nth(4).waitFor()
    // A write the server hasn't had yet must survive a refresh from the server.
    const id = (await dump()).books[0].id
    await page.evaluate((bookId) => new Promise((resolve, reject) => {
      const open = indexedDB.open('bookwise')
      open.onerror = reject
      open.onsuccess = () => {
        const tx = open.result.transaction('mutations', 'readwrite')
        tx.objectStore('mutations').add({ kind: 'addNote', args: { bookId, page: 2, content: 'Written on a train', id: '99999999-9999-4999-8999-999999999999' }, queuedAt: Date.now() })
        tx.oncomplete = resolve
      }
    }), id)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await page.getByRole('button', { name: 'Notes' }).first().click()
    check(await page.getByText('Written on a train').waitFor({ timeout: 5000 }).then(() => true, () => false), 'a note waiting to sync stays visible after a refresh')

    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    check(await until(async () => (await dump()).notes.length === 1), 'and it reaches the account once back online')

    await page.getByRole('button', { name: 'Shelf' }).first().click()
    for (let i = 0; i < 5; i++) {
      await page.getByRole('button', { name: 'Book actions' }).first().click()
      await page.getByRole('menuitem', { name: 'Remove from shelf' }).click()
    }
    check(await until(async () => (await dump()).books.length === 0, 12000), 'removing five books in a row removes all five')
  })

  console.log(failures ? `\n${failures} check(s) failed` : '\nAll reader checks passed')
  process.exit(failures ? 1 : 0)
})()
