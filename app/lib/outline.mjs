// Where each Book, Part and chapter of a PDF starts. Two sources:
//   1. the PDF's own outline (bookmarks), when it has one
//   2. otherwise, headings such as "BOOK THE SECOND" or "CHAPTER IV." read
//      from the page text. Scans usually carry a hidden text layer from OCR.
// A mark is { kind: 'book' | 'chapter', title, page }.

const WORDS =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|' +
  'first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|last'
// OCR often reads a Roman "I" as "l" or "1".
const NUMBER = `(?:\\d{1,3}|[ivxlc1]{1,8}|(?:${WORDS})(?:[- ](?:${WORDS}))?)`
const BOOK_RE = new RegExp(`^(book|part|volume)\\s+(?:the\\s+)?(${NUMBER})(?![\\w])\\s*(.*)$`, 'i')
const CHAPTER_RE = new RegExp(`^(chapter|chap\\.?)\\s+(?:the\\s+)?(${NUMBER})(?![\\w])\\s*(.*)$`, 'i')
const BOOKISH = /^(book|part|volume)\b/i
const MAX_LINE = 70

// "C H A P T E R  I V" → "CHAPTER IV"
function unspace(line) {
  if (!/^(?:\S ){4,}/.test(line)) return line
  return line.split(/\s{2,}/).map((w) => (/^(?:\S )+\S$/.test(w) ? w.replace(/ /g, '') : w)).join(' ')
}

// SHOUTED headings read better in the contents list as "Chapter IV".
function tidy(text) {
  const t = text.replace(/\s+/g, ' ').replace(/^[\s.:,;—–-]+|[\s.:,;—–-]+$/g, '')
  if (t !== t.toUpperCase()) return t
  return t
    .toLowerCase()
    .replace(/(^|[\s"“(-])([a-z])/g, (_, a, b) => a + b.toUpperCase())
    .replace(/\b(book|part|volume|chapter)( the)? ([ivxlc]+)\b/gi, (_, a, the, n) => `${a}${the || ''} ${n.toUpperCase()}`)
}

function matchHeading(line) {
  if (line.length > MAX_LINE) return null
  for (const [kind, re] of [['book', BOOK_RE], ['chapter', CHAPTER_RE]]) {
    const m = re.exec(line)
    if (!m) continue
    // "Chapter 5 shows that…" and "part one of the plan" are sentences.
    const rest = m[3]
    if (rest && !/^[.:—–-]\s*(?:$|["“'‘(]?[A-Z0-9])|^["“'‘(]?[A-Z]/.test(rest)) return null
    if (/^[a-z]/.test(line)) return null
    const word = kind === 'chapter' ? 'Chapter' : m[1]
    return { kind, label: tidy(`${word} ${kind === 'book' && /^\S+\s+the\s/i.test(line) ? 'the ' : ''}${m[2]}`.toUpperCase()), rest: tidy(rest) }
  }
  return null
}

// Headings on one page, given its lines of text from top to bottom.
export function headingsOnPage(lines) {
  const clean = lines.map((l) => unspace(l.trim()).replace(/\s+/g, ' ')).filter(Boolean)
  const found = []
  clean.forEach((line, i) => {
    const h = matchHeading(line)
    if (!h) return
    let name = h.rest
    const next = clean[i + 1]
    // The heading's name is often alone on the next line.
    if (!name && next && next.length <= MAX_LINE && !matchHeading(next) && next === next.toUpperCase() && /[A-Z]{3}/.test(next)) name = tidy(next)
    found.push({ kind: h.kind, label: h.label, title: name ? `${h.label}: ${name}` : h.label })
  })
  // Several at once is the printed table of contents, not chapter starts.
  const count = (kind) => found.filter((h) => h.kind === kind).length
  if (count('chapter') >= 3 || count('book') >= 2) return []
  return found
}

// Turns headings page by page into marks. A heading repeated at the top of
// every page (a running header) counts once.
export function createHeadingCollector() {
  const marks = []
  let book = null
  let chapter = null
  return {
    marks,
    add(page, lines) {
      for (const h of headingsOnPage(lines)) {
        if (h.kind === 'book') {
          if (h.label === book) continue
          book = h.label
          chapter = null
        } else {
          if (h.label === chapter) continue
          chapter = h.label
        }
        marks.push({ kind: h.kind, title: h.title, page })
      }
    },
  }
}

// Text items → lines, top to bottom.
export function linesFromItems(items) {
  const rows = []
  for (const it of items) {
    if (!it.str || !it.str.trim() || !it.transform) continue
    const [x, y] = [it.transform[4], it.transform[5]]
    const size = Math.abs(it.transform[3]) || it.height || 10
    const row = rows.find((r) => Math.abs(r.y - y) < size * 0.5)
    if (row) row.parts.push({ x, end: x + (it.width || 0), str: it.str, size })
    else rows.push({ y, parts: [{ x, end: x + (it.width || 0), str: it.str, size }] })
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) => {
      let line = ''
      let end = null
      for (const p of r.parts.sort((a, b) => a.x - b.x)) {
        line += (end !== null && p.x - end > p.size * 0.12 ? ' ' : '') + p.str
        end = p.end
      }
      return line
    })
}

async function pageOfDest(pdf, dest) {
  const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest
  const ref = explicit?.[0]
  if (Number.isInteger(ref)) return ref + 1
  return ref ? (await pdf.getPageIndex(ref)) + 1 : null
}

// The PDF's own bookmarks, two levels deep.
export async function marksFromBookmarks(pdf) {
  const top = (await pdf.getOutline()) || []
  const flat = []
  const walk = async (nodes, depth) => {
    for (const n of nodes) {
      const page = await pageOfDest(pdf, n.dest).catch(() => null)
      const title = String(n.title || '').replace(/\s+/g, ' ').trim()
      if (page && title) flat.push({ title: title.slice(0, 200), page, depth, parent: n.items?.length > 0 })
      if (depth < 1 && n.items?.length) await walk(n.items, depth + 1)
    }
  }
  await walk(top, 0)
  // Named Books or Parts are the big divisions. Without any, chapters that
  // merely have sub-sections stay chapters, and the sub-sections are left out.
  const named = flat.some((m) => m.depth === 0 && BOOKISH.test(m.title))
  return flat
    .filter((m) => named || m.depth === 0)
    .map(({ title, page, depth }) => ({ kind: depth === 0 && BOOKISH.test(title) ? 'book' : 'chapter', title, page }))
    .sort((a, b) => a.page - b.page)
}

// Pages to look at before deciding that a PDF has no readable text at all.
const TEXT_PROBE_PAGES = 30

// Returns { source: 'bookmarks' | 'text' | 'none', marks, hasText }, or null
// if cancelled. onProgress(page) is called as pages are read.
export async function findMarks(pdf, { isCancelled = () => false, onProgress = () => {} } = {}) {
  const bookmarks = await marksFromBookmarks(pdf).catch(() => [])
  if (isCancelled()) return null
  if (bookmarks.length >= 2) return { source: 'bookmarks', marks: bookmarks, hasText: true }

  const collector = createHeadingCollector()
  const readPage = async (p) => {
    const page = await pdf.getPage(p)
    return linesFromItems((await page.getTextContent()).items)
  }
  let hasText = false
  const probes = Math.min(TEXT_PROBE_PAGES, pdf.numPages)
  for (let i = 0; i < probes && !hasText; i++) {
    if (isCancelled()) return null
    hasText = (await readPage(1 + Math.floor((i * pdf.numPages) / probes)).catch(() => [])).join('').trim().length > 10
  }
  if (!hasText) return { source: 'none', marks: [], hasText: false }

  for (let p = 1; p <= pdf.numPages; p++) {
    if (isCancelled()) return null
    collector.add(p, await readPage(p).catch(() => []))
    if (p % 20 === 0) {
      onProgress(p)
      // Let page rendering and scrolling go first.
      await new Promise((r) => setTimeout(r, 0))
    }
  }
  return { source: collector.marks.length ? 'text' : 'none', marks: collector.marks, hasText: true }
}
