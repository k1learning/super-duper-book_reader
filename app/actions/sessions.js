'use server';

import { requireUser } from '../lib/supabase-ssr/server';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A single session longer than this is almost certainly a tab left open.
const MAX_SESSION_SECONDS = 12 * 60 * 60;

function throwIfError(error) {
  if (error) throw new Error(error.message || 'Unknown database error');
}

function toInt(value, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const n = Math.floor(Number(value) || 0);
  return Math.min(max, Math.max(min, n));
}

function mapSession(row) {
  return {
    id: row.id,
    bookId: row.book_id,
    startedAt: new Date(row.started_at).getTime(),
    endedAt: new Date(row.ended_at).getTime(),
    startPage: row.start_page,
    endPage: row.end_page,
    pagesRead: row.pages_read || 0,
    activeSeconds: row.active_seconds || 0,
  };
}

// Creates or updates one reading session. The reader saves the same session
// id every 30 seconds while it is open, so this is an upsert.
export async function saveSession(session) {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(String(session?.id || ''))) throw new Error('Invalid session id');
  if (!UUID_RE.test(String(session?.bookId || ''))) throw new Error('Invalid book id');

  const startedAt = new Date(Number(session.startedAt));
  const endedAt = new Date(Math.max(Number(session.endedAt), Number(session.startedAt)));
  if (Number.isNaN(startedAt.getTime()) || Number.isNaN(endedAt.getTime())) {
    throw new Error('Invalid session time');
  }

  const { error } = await supabase.from('reading_sessions').upsert({
    id: session.id,
    user_id: user.id,
    book_id: session.bookId,
    started_at: startedAt.toISOString(),
    ended_at: endedAt.toISOString(),
    start_page: toInt(session.startPage, 1),
    end_page: toInt(session.endPage, 1),
    pages_read: toInt(session.pagesRead, 0, 100000),
    active_seconds: toInt(session.activeSeconds, 0, MAX_SESSION_SECONDS),
  });
  throwIfError(error);
}

// Sessions that started on or after `since` (ms since epoch).
export async function getSessions(since) {
  const { supabase, user } = await requireUser();
  const sinceDate = new Date(Number(since) || 0);
  const { data, error } = await supabase
    .from('reading_sessions')
    .select('*')
    .eq('user_id', user.id)
    .gte('started_at', sinceDate.toISOString())
    .order('started_at', { ascending: false })
    .limit(2000);
  throwIfError(error);
  return (data || []).map(mapSession);
}
