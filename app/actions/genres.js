'use server';

// Sorts books into shelf sections (Fiction, Philosophy, Business, …).
//
//   1. Look the book up by title and author in Open Library and Google Books
//      and map their subject headings to the fixed list in lib/genres.js.
//   2. If neither knows the book and ANTHROPIC_API_KEY is set, ask a small
//      Claude model to pick from the same fixed list.
//   3. A section the reader picks by hand (genre_source = 'manual') is never
//      overwritten.
//
// Every query runs as the signed-in reader, so Row Level Security keeps each
// reader's books their own; the lookups only send a title and an author.

import { requireUser } from '../lib/supabase-ssr/server';
import { GENRES, cleanGenres, genresFromSubjects, searchableAuthor, searchableTitle } from '../lib/genres';

const LOOKUP_TIMEOUT_MS = 6000;
const MAX_PER_CALL = 8;
const UA = 'Bookwise/1.0 (reading app; genre lookup)';

async function getJson(url, init = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LOOKUP_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal, headers: { 'user-agent': UA, ...(init.headers || {}) }, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function openLibrarySubjects(title, author) {
  const params = new URLSearchParams({ title, fields: 'title,subject', limit: '5' });
  if (author) params.set('author', author);
  let data = await getJson(`https://openlibrary.org/search.json?${params}`);
  if (!data?.docs?.length && author) {
    params.delete('author');
    data = await getJson(`https://openlibrary.org/search.json?${params}`);
  }
  // The best-matching work's subjects first, then the others'.
  return (data?.docs || []).flatMap((d) => d.subject || []).slice(0, 80);
}

async function googleBooksSubjects(title, author) {
  let q = `intitle:${title}`;
  if (author) q += ` inauthor:${author}`;
  const params = new URLSearchParams({ q, maxResults: '5', printType: 'books', fields: 'items(volumeInfo(categories))' });
  if (process.env.GOOGLE_BOOKS_API_KEY) params.set('key', process.env.GOOGLE_BOOKS_API_KEY);
  const data = await getJson(`https://www.googleapis.com/books/v1/volumes?${params}`);
  // "Business & Economics / Leadership" → both halves count.
  return (data?.items || []).flatMap((i) => i.volumeInfo?.categories || []).flatMap((c) => c.split('/'));
}

async function askClaude(title, author) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return [];
  const data = await getJson('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: process.env.BOOKWISE_GENRE_MODEL || 'claude-haiku-5-5',
      max_tokens: 60,
      messages: [
        {
          role: 'user',
          content:
            `Pick 1 or 2 sections for this book from this list only: ${GENRES.join(', ')}.\n` +
            `Title: ${title}\nAuthor: ${author || 'unknown'}\n` +
            'Reply with a JSON array of section names and nothing else. If you do not recognise the book, reply [].',
        },
      ],
    }),
  });
  const text = (data?.content || []).map((c) => c.text || '').join('');
  try {
    return cleanGenres(JSON.parse(text.match(/\[[^\]]*\]/)?.[0] || '[]')).slice(0, 2);
  } catch {
    return [];
  }
}

// Returns { genres, sure } — sure is false when every lookup failed (offline,
// rate-limited), so the book is tried again later instead of filed as unknown.
async function classify(book) {
  const title = searchableTitle(book.title);
  const author = searchableAuthor(book.author);
  if (!title) return { genres: [], sure: true };

  const results = await Promise.allSettled([openLibrarySubjects(title, author), googleBooksSubjects(title, author)]);
  const reached = results.some((r) => r.status === 'fulfilled');
  const subjects = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  let genres = genresFromSubjects(subjects);

  if (genres.length === 0) {
    try {
      genres = await askClaude(title, author);
    } catch {
      // Optional fallback; the book stays unsorted.
    }
  }
  return { genres, sure: genres.length > 0 || reached };
}

// Classifies the reader's books that have never been sorted (or all given
// ids when force is true, except hand-picked ones). Returns the number updated.
export async function classifyBooks(ids, { force = false } = {}) {
  const { supabase, user } = await requireUser();
  const safeIds = (Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string').slice(0, MAX_PER_CALL);
  if (safeIds.length === 0) return 0;

  let query = supabase.from('books').select('id, title, author, genre_source').in('id', safeIds).eq('user_id', user.id);
  query = force ? query.or('genre_source.is.null,genre_source.eq.auto') : query.is('genre_source', null);
  const { data: rows, error } = await query;
  if (error) throw new Error(error.message);

  let updated = 0;
  await Promise.all(
    (rows || []).map(async (row) => {
      const { genres, sure } = await classify(row);
      if (!sure) return;
      const { error: upErr } = await supabase
        .from('books')
        .update({ genres, genre_source: 'auto' })
        .eq('id', row.id)
        .eq('user_id', user.id)
        .or('genre_source.is.null,genre_source.eq.auto');
      if (!upErr) updated += 1;
    })
  );
  return updated;
}
