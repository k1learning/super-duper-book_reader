-- ───────────────────────────────────────────────────────────────────────────
-- 002 · Local-first PDFs, real reading sessions, one note model.
--
-- Run once in Supabase → SQL Editor BEFORE deploying the app code that ships
-- with it. Safe to re-run. Needs 001_per_user_auth.sql first.
--
--   • books: PDFs are no longer uploaded. Each book records a fingerprint of
--     the reader's local file so the same file can be re-added on another
--     device and reconnect to its progress and notes. Adds last_opened_at for
--     the "welcome back" card.
--   • reading_sessions: one row per reading session. "Pages read", minutes,
--     pace and days read are all derived from these, never from the current
--     page number.
--   • Status "Abandoned" becomes "Paused" (shown as "Set aside").
--   • The old free-form notepad (canvas_notes) is folded into a page note so
--     nothing is lost. The canvas_notes table itself is left in place.
--
-- NOT yet applied to the live project.
-- ───────────────────────────────────────────────────────────────────────────

begin;

-- ── 1. books: local file fingerprint + last opened ────────────────────────

alter table public.books add column if not exists fingerprint text;
alter table public.books add column if not exists file_name text;
alter table public.books add column if not exists file_size bigint;
alter table public.books add column if not exists last_opened_at timestamptz;

-- One shelf entry per file per reader.
create unique index if not exists books_user_fingerprint_idx
  on public.books(user_id, fingerprint)
  where fingerprint is not null;

update public.books set status = 'Paused' where status = 'Abandoned';

-- ── 2. reading_sessions ───────────────────────────────────────────────────

create table if not exists public.reading_sessions (
  id uuid primary key,                       -- generated on the device so retries upsert
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  start_page integer,
  end_page integer,
  pages_read integer not null default 0 check (pages_read >= 0),
  active_seconds integer not null default 0 check (active_seconds >= 0),
  created_at timestamptz not null default now(),
  check (ended_at >= started_at)
);

create index if not exists reading_sessions_user_started_idx
  on public.reading_sessions(user_id, started_at desc);
create index if not exists reading_sessions_book_idx
  on public.reading_sessions(book_id);

alter table public.reading_sessions enable row level security;

drop policy if exists "Owner manages reading sessions" on public.reading_sessions;
create policy "Owner manages reading sessions" on public.reading_sessions
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.books b where b.id = reading_sessions.book_id and b.user_id = auth.uid())
  );

-- ── 3. Fold the old notepad into page notes ───────────────────────────────

insert into public.notes (book_id, page, content, timestamp)
select c.book_id, 1, 'From your old notepad:' || E'\n\n' || c.text, coalesce(c.updated_at, now())
from public.canvas_notes c
where coalesce(btrim(c.text), '') <> ''
  and not exists (
    select 1 from public.notes n
    where n.book_id = c.book_id and n.content like 'From your old notepad:%'
  );

commit;

-- ── 4. Check ──────────────────────────────────────────────────────────────
-- select count(*) from public.reading_sessions;
-- select id, title, fingerprint, last_opened_at from public.books order by added_at desc;
