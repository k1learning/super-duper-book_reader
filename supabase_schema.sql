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
  file_path text,  -- path in the private book-files bucket
  total_pages integer default 0,
  current_page integer default 1,
  status text default 'To Read',
  genres text[],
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

-- Helpful index: most reads filter notes by book_id.
create index if not exists notes_book_id_idx on public.notes(book_id);

-- ── Per-user security, private PDF bucket ─────────────────────────────────
-- Row Level Security, storage buckets, and policies live in the migration so
-- there is one source of truth. Run it right after this file:
--   supabase/migrations/001_per_user_auth.sql
