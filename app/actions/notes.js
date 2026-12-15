'use server';

import { requireUser } from '../lib/supabase-ssr/server';

const MAX_NOTE_LENGTH = 20000;

function mapNote(row) {
    if (!row) return null;
    return {
        id: row.id,
        page: row.page,
        content: row.content,
        timestamp: row.timestamp ? new Date(row.timestamp).getTime() : Date.now(),
    };
}

function throwIfError(error) {
    if (error) {
        throw new Error(error.message || 'Unknown database error');
    }
}

function cleanContent(content) {
    const text = String(content ?? '');
    if (text.length > MAX_NOTE_LENGTH) {
        throw new Error(`Notes are limited to ${MAX_NOTE_LENGTH.toLocaleString()} characters.`);
    }
    return text;
}

// Confirms the book belongs to the signed-in user before touching its notes.
// RLS enforces the same rule in the database; this gives a clear error early.
async function requireOwnedBook(bookId) {
    const { supabase, user } = await requireUser();
    const { data, error } = await supabase
        .from('books')
        .select('id')
        .eq('id', bookId)
        .eq('user_id', user.id)
        .maybeSingle();
    throwIfError(error);
    if (!data) throw new Error('Book not found');
    return { supabase, user };
}

// ─── Text Notes ────────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// `id` is generated on the device, so a note written offline and replayed
// later is saved once, not twice.
export async function addNote(bookId, page, content, id = null) {
    const { supabase } = await requireOwnedBook(bookId);
    const row = {
        book_id: bookId,
        page: Math.max(1, Math.floor(Number(page) || 1)),
        content: cleanContent(content),
    };
    if (id && UUID_RE.test(String(id))) row.id = id;
    const { data, error } = await supabase
        .from('notes')
        .upsert(row)
        .select()
        .single();
    throwIfError(error);
    return mapNote(data);
}

export async function updateNote(bookId, noteId, content) {
    const { supabase } = await requireOwnedBook(bookId);
    const { data, error } = await supabase
        .from('notes')
        .update({ content: cleanContent(content), timestamp: new Date().toISOString() })
        .eq('id', noteId)
        .eq('book_id', bookId)
        .select()
        .maybeSingle();
    throwIfError(error);
    return mapNote(data);
}

export async function deleteNote(bookId, noteId) {
    const { supabase } = await requireOwnedBook(bookId);
    const { error } = await supabase
        .from('notes')
        .delete()
        .eq('id', noteId)
        .eq('book_id', bookId);
    throwIfError(error);
}
