'use client'

import React, { useState } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { updateNote } from '../lib/db'

// One page note: page link, text, edit in place, delete (with Undo, via
// onDelete from the library).
export default function NoteItem({ bookId, note, current, onGoToPage, onDelete, onSaved }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(note.content || '')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const value = text.trim()
    if (!value) return
    setSaving(true)
    await updateNote(bookId, note.id, value)
    setSaving(false)
    setEditing(false)
    onSaved?.()
  }

  return (
    <li className={`note-item${current ? ' current' : ''}`} style={{ listStyle: 'none' }}>
      <div className="note-item-head">
        <button type="button" className="note-item-page" onClick={() => onGoToPage?.(note.page || 1)} disabled={!onGoToPage}>
          Page {note.page || 1}
        </button>
        {!editing && (
          <div className="note-item-actions">
            <button type="button" className="icon-btn" aria-label={`Edit note on page ${note.page}`} onClick={() => setEditing(true)}>
              <Pencil size={15} />
            </button>
            <button type="button" className="icon-btn" aria-label={`Delete note on page ${note.page}`} onClick={() => onDelete(note)}>
              <Trash2 size={15} />
            </button>
          </div>
        )}
      </div>
      {editing ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label className="sr-only" htmlFor={`edit-${note.id}`}>Edit note</label>
          <textarea
            id={`edit-${note.id}`}
            className="textarea"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save()
              if (e.key === 'Escape') {
                e.stopPropagation()
                setEditing(false)
                setText(note.content || '')
              }
            }}
            autoFocus
          />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditing(false); setText(note.content || '') }}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving || !text.trim()}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      ) : (
        <div className="note-item-text">{note.content}</div>
      )}
    </li>
  )
}
