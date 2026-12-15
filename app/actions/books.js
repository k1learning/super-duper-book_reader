'use server';

import { requireUser } from '../lib/supabase-ssr/server';

const BUCKET = 'book-files';
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 6; // 6 hours; PDFs are cached locally after first open.
const PUBLIC_URL_MARKER = `/storage/v1/object/public/${BUCKET}/`;
const ALLOWED_STATUSES = ['To Read', 'In Progress', 'Read'];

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
    status: book.status || 'To Read',
    genres: book.genres || [],
    notes: Array.isArray(book.notes) ? book.notes.map(mapNote) : [],
    rating: book.rating || 0,
    review: book.review || '',
    format: book.format || 'Digital',
    saved: book.saved || false,
    addedAt: book.added_at ? new Date(book.added_at).getTime() : Date.now(),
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

// The PDF itself is uploaded straight from the browser to Supabase Storage
// (see app/lib/db.js) so large files don't hit the serverless request-size
// limit. This action only records the book once the upload has succeeded.
export async function addBook(input) {
  const { supabase, user } = await requireUser();

  const title = String(input?.title || '').trim();
  const author = String(input?.author || '').trim();
  const coverUrl = String(input?.coverUrl || '').trim();
  const filePath = String(input?.filePath || '');
  const genres = Array.isArray(input?.genres)
    ? input.genres.filter((g) => typeof g === 'string' && g.trim()).map((g) => g.trim())
    : [];

  if (!title) throw new Error('Title is required');
  if (!filePath.startsWith(`${user.id}/`) || filePath.includes('..')) {
    throw new Error('Invalid file upload. Please try adding the book again.');
  }
  if (coverUrl && !/^https?:\/\//i.test(coverUrl)) {
    throw new Error('Cover URL must start with http:// or https://');
  }

  const { data, error } = await supabase
    .from('books')
    .insert({
      user_id: user.id,
      title,
      author: author || null,
      cover_url: coverUrl || null,
      file_path: filePath,
      genres,
      status: 'To Read',
      added_at: new Date().toISOString(),
    })
    .select('*, notes(*)')
    .single();

  if (error) {
    // Don't leave an orphaned PDF behind if the row couldn't be saved.
    await supabase.storage.from(BUCKET).remove([filePath]);
    throwIfError(error);
  }
  const [book] = await mapBooksWithSignedUrls(supabase, [data]);
  return book;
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
  if (updates.saved !== undefined) dbUpdates.saved = Boolean(updates.saved);
  if (updates.author !== undefined) dbUpdates.author = String(updates.author || '');
  if (updates.status !== undefined) {
    if (!ALLOWED_STATUSES.includes(updates.status)) throw new Error('Invalid status');
    dbUpdates.status = updates.status;
  }
  if (updates.genres !== undefined) dbUpdates.genres = Array.isArray(updates.genres) ? updates.genres : [];
  if (updates.review !== undefined) dbUpdates.review = String(updates.review || '');
  if (updates.rating !== undefined) {
    const rating = Number(updates.rating);
    dbUpdates.rating = Number.isFinite(rating) ? Math.min(5, Math.max(0, Math.round(rating))) : 0;
  }
  if (updates.coverUrl !== undefined) dbUpdates.cover_url = updates.coverUrl || null;
  if (updates.title !== undefined) {
    const title = String(updates.title || '').trim();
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

export async function updateBookProgress(id, page) {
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
  if (status === 'To Read') status = 'In Progress';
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

export async function addBooksToCategory(ids, category) {
  const { supabase, user } = await requireUser();
  const name = String(category || '').trim();
  const safeIds = cleanIds(ids);
  if (!name || safeIds.length === 0) return;

  const { data: books, error } = await supabase
    .from('books')
    .select('id, genres')
    .in('id', safeIds)
    .eq('user_id', user.id);
  throwIfError(error);

  const updates = (books || [])
    .filter((book) => !(book.genres || []).includes(name))
    .map((book) =>
      supabase
        .from('books')
        .update({ genres: [...(book.genres || []), name] })
        .eq('id', book.id)
        .eq('user_id', user.id)
    );
  const results = await Promise.all(updates);
  for (const { error: updateError } of results) throwIfError(updateError);
}

export async function getLibraryStats() {
  const { supabase, user } = await requireUser();
  const { data: books, error } = await supabase
    .from('books')
    .select('id, current_page, status, notes(id)')
    .eq('user_id', user.id);
  throwIfError(error);

  const safeBooks = books || [];
  return {
    totalBooks: safeBooks.length,
    // A book nobody has opened yet sits on page 1; don't count that as read.
    totalPagesRead: safeBooks.reduce(
      (sum, b) => sum + (b.status === 'To Read' ? 0 : b.current_page || 0),
      0
    ),
    totalNotes: safeBooks.reduce((sum, b) => sum + ((b.notes || []).length || 0), 0),
  };
}
