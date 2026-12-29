'use server';

import { requireUser } from '../lib/supabase-ssr/server';
import { cleanGenres } from '../lib/genres';

const BUCKET = 'book-files';
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 6; // 6 hours; PDFs are cached locally after first open.
const PUBLIC_URL_MARKER = `/storage/v1/object/public/${BUCKET}/`;
const ALLOWED_STATUSES = ['To Read', 'In Progress', 'Read', 'Paused'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function throwIfError(error) {
  if (error) {
    throw new Error(error.message || 'Unknown database error');
  }
}

// Storage path of a book's PDF. New books store it in `file_path`; older
// books only have a public URL in `file_url`, so derive the path from that.
function storagePathOf(row) {
  if (row?.file_path) return row.file_path;
  const url = row?.file_url || '';
  const idx = url.indexOf(PUBLIC_URL_MARKER);
  return idx === -1 ? null : decodeURIComponent(url.slice(idx + PUBLIC_URL_MARKER.length));
}

function mapNote(note) {
  if (!note) return null;
  return {
    id: note.id,
    page: note.page,
    content: note.content,
    timestamp: new Date(note.timestamp).getTime(),
  };
}

function mapBook(book, signedUrl) {
  if (!book) return null;
  return {
    id: book.id,
    title: book.title,
    author: book.author || '',
    coverUrl: book.cover_url || '',
    fileUrl: signedUrl || '',
    totalPages: book.total_pages || 0,
    currentPage: book.current_page || 1,
    status: book.status === 'Abandoned' ? 'Paused' : book.status || 'To Read',
    notes: Array.isArray(book.notes) ? book.notes.map(mapNote) : [],
    fingerprint: book.fingerprint || null,
    fileName: book.file_name || '',
    fileSize: book.file_size || 0,
    // Only books added before local-first have a copy in Storage.
    hasCloudCopy: Boolean(storagePathOf(book)),
    addedAt: book.added_at ? new Date(book.added_at).getTime() : Date.now(),
    lastOpenedAt: book.last_opened_at ? new Date(book.last_opened_at).getTime() : null,
    genres: cleanGenres(book.genres),
    // null: not sorted yet · 'auto': sorted by Bookwise · 'manual': picked by the reader
    genreSource: book.genre_source || null,
  };
}

// Signs every book's PDF path in one request (the bucket is private).
async function mapBooksWithSignedUrls(supabase, rows) {
  const paths = [...new Set(rows.map(storagePathOf).filter(Boolean))];
  const urlByPath = new Map();
  if (paths.length > 0) {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
    if (!error) {
      for (const item of data || []) {
        if (item?.signedUrl && item.path) urlByPath.set(item.path, item.signedUrl);
      }
    }
  }
  return rows.map((row) => mapBook(row, urlByPath.get(storagePathOf(row))));
}

function cleanIds(ids) {
  return (Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && id.length > 0);
}

export async function getBooks() {
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from('books')
    .select('*, notes(*)')
    .eq('user_id', user.id)
    .order('added_at', { ascending: false });
  throwIfError(error);
  return mapBooksWithSignedUrls(supabase, data || []);
}

export async function getBook(id) {
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from('books')
    .select('*, notes(*)')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();
  throwIfError(error);
  if (!data) return null;
  const [book] = await mapBooksWithSignedUrls(supabase, [data]);
  return book;
}

// Records a book whose PDF stays on the reader's device. Nothing is
// uploaded: the fingerprint lets the same file reconnect to this row on
// another device. The id is generated on the device so an add made offline
// can be replayed safely.
export async function addBook(input) {
  const { supabase, user } = await requireUser();

  const id = String(input?.id || '');
  const title = String(input?.title || '').trim().slice(0, 300);
  const author = String(input?.author || '').trim().slice(0, 300);
  const fingerprint = String(input?.fingerprint || '');
  const fileName = String(input?.fileName || '').slice(0, 300);
  const fileSize = Math.max(0, Math.floor(Number(input?.fileSize) || 0));
  const totalPages = Math.max(0, Math.floor(Number(input?.totalPages) || 0));

  if (!UUID_RE.test(id)) throw new Error('Invalid book id');
  if (!title) throw new Error('Title is required');
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error('Invalid file fingerprint');

  // Same file already on this reader's shelf (e.g. added on another device).
  const { data: existing, error: existingError } = await supabase
    .from('books')
    .select('*, notes(*)')
    .eq('user_id', user.id)
    .eq('fingerprint', fingerprint)
    .maybeSingle();
  throwIfError(existingError);
  if (existing) return { ...mapBook(existing), duplicate: true };

  const { data, error } = await supabase
    .from('books')
    .upsert(
      {
        id,
        user_id: user.id,
        title,
        author: author || null,
        fingerprint,
        file_name: fileName || null,
        file_size: fileSize,
        total_pages: totalPages,
        status: 'To Read',
        added_at: new Date().toISOString(),
      },
      { onConflict: 'id', ignoreDuplicates: false }
    )
    .select('*, notes(*)')
    .single();
  throwIfError(error);
  return mapBook(data);
}

export async function markBookOpened(id) {
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from('books')
    .update({ last_opened_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', user.id);
  throwIfError(error);
}

export async function setBookFingerprint(id, { fingerprint, fileName, fileSize }) {
  const { supabase, user } = await requireUser();
  if (!/^[0-9a-f]{64}$/.test(String(fingerprint || ''))) throw new Error('Invalid file fingerprint');
  const { error } = await supabase
    .from('books')
    .update({
      fingerprint,
      file_name: String(fileName || '').slice(0, 300) || null,
      file_size: Math.max(0, Math.floor(Number(fileSize) || 0)),
    })
    .eq('id', id)
    .eq('user_id', user.id);
  throwIfError(error);
}

export async function deleteBooks(ids) {
  const { supabase, user } = await requireUser();
  const safeIds = cleanIds(ids);
  if (safeIds.length === 0) return;

  const { data: rows, error: readError } = await supabase
    .from('books')
    .select('id, file_path, file_url')
    .in('id', safeIds)
    .eq('user_id', user.id);
  throwIfError(readError);

  const { error } = await supabase
    .from('books')
    .delete()
    .in('id', safeIds)
    .eq('user_id', user.id);
  throwIfError(error);

  // Remove the PDFs too, so deleted books don't keep using storage.
  const paths = (rows || []).map(storagePathOf).filter(Boolean);
  if (paths.length > 0) {
    const { error: storageError } = await supabase.storage.from(BUCKET).remove(paths);
    if (storageError) {
      // The book is already gone; a leftover file is not worth failing the delete.
      console.warn('deleteBooks: could not remove PDF files', storageError.message);
    }
  }
}

export async function deleteBook(id) {
  await deleteBooks([id]);
}

export async function updateBookDetails(id, updates) {
  const { supabase, user } = await requireUser();
  const dbUpdates = {};
  if (updates.author !== undefined) dbUpdates.author = String(updates.author || '').trim().slice(0, 300) || null;
  if (updates.status !== undefined) {
    if (!ALLOWED_STATUSES.includes(updates.status)) throw new Error('Invalid status');
    dbUpdates.status = updates.status;
  }
  if (updates.genres !== undefined) {
    // Picked by hand: Bookwise never re-sorts this book.
    dbUpdates.genres = cleanGenres(updates.genres);
    dbUpdates.genre_source = 'manual';
  }
  if (updates.title !== undefined) {
    const title = String(updates.title || '').trim().slice(0, 300);
    if (!title) throw new Error('Title is required');
    dbUpdates.title = title;
  }

  if (Object.keys(dbUpdates).length === 0) return getBook(id);

  const { data, error } = await supabase
    .from('books')
    .update(dbUpdates)
    .eq('id', id)
    .eq('user_id', user.id)
    .select('*, notes(*)')
    .single();
  throwIfError(error);
  const [book] = await mapBooksWithSignedUrls(supabase, [data]);
  return book;
}

// `reopen`: the reader reached the last page and then went back in the same
// sitting, so a book marked finished goes back to In Progress.
export async function updateBookProgress(id, page, { reopen = false } = {}) {
  const { supabase, user } = await requireUser();
  const { data: book, error: bookError } = await supabase
    .from('books')
    .select('total_pages, status')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();
  throwIfError(bookError);
  if (!book) return;

  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  let status = book.status;
  if (status === 'To Read' || status === 'Paused' || status === 'Abandoned') status = 'In Progress';
  if (reopen && status === 'Read' && safePage < book.total_pages) status = 'In Progress';
  if (book.total_pages > 0 && safePage >= book.total_pages) status = 'Read';

  const { error } = await supabase
    .from('books')
    .update({ current_page: safePage, status })
    .eq('id', id)
    .eq('user_id', user.id);
  throwIfError(error);
}

export async function updateBookTotalPages(id, total) {
  const { supabase, user } = await requireUser();
  const safeTotal = Math.max(0, Math.floor(Number(total) || 0));
  const { error } = await supabase
    .from('books')
    .update({ total_pages: safeTotal })
    .eq('id', id)
    .eq('user_id', user.id);
  throwIfError(error);
}

export async function updateBooksStatus(ids, status) {
  const { supabase, user } = await requireUser();
  if (!ALLOWED_STATUSES.includes(status)) throw new Error('Invalid status');
  const safeIds = cleanIds(ids);
  if (safeIds.length === 0) return;
  const { error } = await supabase
    .from('books')
    .update({ status })
    .in('id', safeIds)
    .eq('user_id', user.id);
  throwIfError(error);
}

// Removes every book (and, by cascade, its notes and reading sessions) for
// the signed-in reader. Used by "Delete all my data" in Settings.
export async function deleteAllMyData() {
  const { supabase, user } = await requireUser();
  const { data: rows, error: readError } = await supabase
    .from('books')
    .select('id, file_path, file_url')
    .eq('user_id', user.id);
  throwIfError(readError);
  await deleteBooks((rows || []).map((r) => r.id));
}
