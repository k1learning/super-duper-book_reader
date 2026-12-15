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

export async function addNote(bookId, page, content) {
    const { supabase } = await requireOwnedBook(bookId);
    const { data, error } = await supabase
        .from('notes')
        .insert({
            book_id: bookId,
            page: Math.max(1, Math.floor(Number(page) || 1)),
            content: cleanContent(content),
        })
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

// ─── Canvas Notes ──────────────────────────────────────────────────────────

export async function getCanvasNotes(bookId) {
    const { supabase } = await requireOwnedBook(bookId);
    const { data, error } = await supabase
        .from('canvas_notes')
        .select('*')
        .eq('book_id', bookId)
        .maybeSingle();
    throwIfError(error);
    if (!data) return null;

    return {
        text: data.text || '',
        strokes: data.strokes || [],
        updatedAt: new Date(data.updated_at).getTime(),
    };
}

export async function saveCanvasNotes(bookId, data) {
    const { supabase } = await requireOwnedBook(bookId);
    const payload = {
        book_id: bookId,
        text: cleanContent(data?.text ?? ''),
        strokes: Array.isArray(data?.strokes) ? data.strokes : [],
        updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
        .from('canvas_notes')
        .upsert(payload);
    throwIfError(error);

    return { text: payload.text, strokes: payload.strokes, updatedAt: Date.now() };
}
