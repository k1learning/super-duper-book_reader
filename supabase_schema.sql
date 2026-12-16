-- ───────────────────────────────────────────────────────────────────────────
-- Bookwise schema (tables). Safe to re-run: every statement is idempotent.
-- Apply via Supabase → SQL Editor → New query → paste → Run.
-- ───────────────────────────────────────────────────────────────────────────

create extension if not exists "uuid-ossp";

-- ── Tables ────────────────────────────────────────────────────────────────

create table if not exists public.books (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references auth.users(id) on delete cascade default auth.uid(),
  title text not null,
  author text,
  cover_url text,
  file_url text,   -- legacy public URL (older books only)
  file_path text,  -- legacy: path in the private book-files bucket (books added before 002)
  fingerprint text, -- SHA-256 of the reader's local file (first + last 1 MB + size)
  file_name text,
  file_size bigint,
  last_opened_at timestamptz,
  total_pages integer default 0,
  current_page integer default 1,
  status text default 'To Read',
  genres text[],   -- shelf sections, from the fixed list in app/lib/genres.js
  genre_source text check (genre_source in ('auto', 'manual')), -- null: not sorted yet
  rating integer default 0,
  review text,
  format text default 'Digital',
  saved boolean default false,
  added_at timestamptz default now()
);

create table if not exists public.notes (
  id uuid primary key default uuid_generate_v4(),
  book_id uuid references public.books(id) on delete cascade not null,
  page integer,
  content text,
  timestamp timestamptz default now()
);

create table if not exists public.canvas_notes (
  book_id uuid primary key references public.books(id) on delete cascade,
  text text,
  strokes jsonb,
  updated_at timestamptz default now()
);

create table if not exists public.reading_sessions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  start_page integer,
  end_page integer,
  pages_read integer not null default 0,
  active_seconds integer not null default 0,
  created_at timestamptz not null default now()
);

-- Helpful index: most reads filter notes by book_id.
create index if not exists notes_book_id_idx on public.notes(book_id);

-- ── Per-user security, private PDF bucket ─────────────────────────────────
-- Row Level Security, storage buckets, and policies live in the migration so
-- there is one source of truth. Run them in order right after this file:
--   supabase/migrations/001_per_user_auth.sql
--   supabase/migrations/002_local_first_and_reading_sessions.sql
