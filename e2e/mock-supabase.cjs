// Minimal in-memory stand-in for Supabase (auth/v1/user, PostgREST subset, storage stubs) for local UI testing.
const http = require('http')
const crypto = require('crypto')
const meta = { full_name: 'Test Reader' }
const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'reader@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {} }
const db = { books: [], notes: [], reading_sessions: [], canvas_notes: [] }
const COLS = {
  books: { user_id: null, title: null, author: null, cover_url: null, file_url: null, file_path: null, fingerprint: null, file_name: null, file_size: null, last_opened_at: null, total_pages: 0, current_page: 1, status: 'To Read', genres: null, genre_source: null, rating: 0, review: null, format: 'Digital', saved: false, added_at: () => new Date().toISOString() },
  notes: { book_id: null, page: null, content: null, timestamp: () => new Date().toISOString() },
  reading_sessions: { user_id: null, book_id: null, started_at: null, ended_at: null, start_page: null, end_page: null, pages_read: 0, active_seconds: 0, created_at: () => new Date().toISOString() },
}
function withDefaults(table, row) {
  const out = { id: row.id || crypto.randomUUID() }
  for (const [k, v] of Object.entries(COLS[table] || {})) out[k] = typeof v === 'function' ? v() : v
  return { ...out, ...row }
}
function parseFilters(params) {
  const f = []
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'on_conflict', 'columns'].includes(k)) continue
    const m = /^(eq|gte|lte|in|is)\.(.*)$/.exec(v)
    if (m) f.push([k, m[1], m[2]])
  }
  return f
}
function match(row, filters) {
  return filters.every(([k, op, val]) => {
    const r = row[k] == null ? null : String(row[k])
    if (op === 'eq') return r === val
    if (op === 'is') return val === 'null' ? row[k] == null : true
    if (op === 'gte') return row[k] != null && new Date(row[k]) >= new Date(val)
    if (op === 'lte') return row[k] != null && new Date(row[k]) <= new Date(val)
    if (op === 'in') return val.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, '')).includes(r)
    return true
  })
}
function shape(table, rows, select) {
  if (!select || !/notes\(/.test(select)) return rows
  return rows.map((r) => ({ ...r, notes: db.notes.filter((n) => n.book_id === r.id) }))
}
function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', ...headers })
  res.end(body === undefined ? '' : JSON.stringify(body))
}
http.createServer((req, res) => {
  let data = ''
  req.on('data', (c) => (data += c))
  req.on('end', () => {
    const url = new URL(req.url, 'http://x')
    if (req.method === 'OPTIONS') return send(res, 204)
    if (url.pathname === '/auth/v1/user') {
      if (req.method === 'PUT') Object.assign(meta, JSON.parse(data || '{}').data || {})
      return send(res, 200, { ...USER, user_metadata: { ...meta } })
    }
    if (url.pathname === '/__meta' && req.method === 'POST') { for (const k of Object.keys(meta)) delete meta[k]; Object.assign(meta, JSON.parse(data)); return send(res, 200, { ok: true }) }
    if (url.pathname === '/auth/v1/logout') return send(res, 204)
    if (url.pathname.startsWith('/storage/v1/bucket')) return send(res, 200, [])
    if (url.pathname.startsWith('/storage/v1/')) return send(res, 200, [])
    if (url.pathname === '/__dump') return send(res, 200, db)
    if (url.pathname === '/__set' && req.method === 'POST') { Object.assign(db, JSON.parse(data)); return send(res, 200, { ok: true }) }
    const m = /^\/rest\/v1\/(\w+)$/.exec(url.pathname)
    if (!m) return send(res, 404, { message: 'not found ' + url.pathname })
    const table = m[1]
    if (!db[table]) return send(res, 404, { message: `relation ${table} does not exist`, code: '42P01' })
    const filters = parseFilters(url.searchParams)
    const select = url.searchParams.get('select')
    const single = (req.headers.accept || '').includes('vnd.pgrst.object')
    const prefer = req.headers.prefer || ''
    let rows
    if (req.method === 'GET' || req.method === 'HEAD') {
      rows = db[table].filter((r) => match(r, filters))
      const order = url.searchParams.get('order')
      if (order) { const [col, dir] = order.split('.'); rows.sort((a, b) => (a[col] > b[col] ? 1 : -1) * (dir === 'desc' ? -1 : 1)) }
      if (url.searchParams.get('limit')) rows = rows.slice(0, Number(url.searchParams.get('limit')))
    } else if (req.method === 'POST') {
      const body = JSON.parse(data || '[]')
      const list = Array.isArray(body) ? body : [body]
      rows = []
      for (const item of list) {
        if (table !== 'books' || !item.user_id) item.user_id = item.user_id || USER.id
        if (table === 'notes') delete item.user_id
        if (table === 'books' && item.fingerprint && db.books.some((b) => b.fingerprint === item.fingerprint && b.user_id === item.user_id && b.id !== item.id)) {
          return send(res, 409, { code: '23505', message: 'duplicate key value violates unique constraint "books_user_fingerprint_idx"' })
        }
        const idx = item.id ? db[table].findIndex((r) => r.id === item.id) : -1
        if (idx >= 0 && prefer.includes('merge-duplicates')) { db[table][idx] = { ...db[table][idx], ...item }; rows.push(db[table][idx]) }
        else if (idx >= 0) return send(res, 409, { code: '23505', message: 'duplicate key' })
        else { const row = withDefaults(table, item); db[table].push(row); rows.push(row) }
      }
    } else if (req.method === 'PATCH') {
      const body = JSON.parse(data || '{}')
      rows = db[table].filter((r) => match(r, filters))
      rows.forEach((r) => Object.assign(r, body))
    } else if (req.method === 'DELETE') {
      rows = db[table].filter((r) => match(r, filters))
      db[table] = db[table].filter((r) => !rows.includes(r))
      if (table === 'books') { const ids = new Set(rows.map((r) => r.id)); db.notes = db.notes.filter((n) => !ids.has(n.book_id)); db.reading_sessions = db.reading_sessions.filter((s) => !ids.has(s.book_id)) }
    }
    const out = shape(table, rows, select)
    const headers = { 'content-range': `0-${Math.max(0, out.length - 1)}/${out.length}` }
    if (req.method === 'HEAD') return send(res, 200, undefined, headers)
    if (single) {
      if (out.length !== 1) return send(res, 406, { code: 'PGRST116', message: `JSON object requested, multiple (or no) rows returned`, details: `The result contains ${out.length} rows` })
      return send(res, 200, out[0], headers)
    }
    if (req.method !== 'GET' && !prefer.includes('return=representation')) return send(res, 204, undefined, headers)
    send(res, 200, out, headers)
  })
}).listen(54321, () => console.log('mock supabase on 54321'))
