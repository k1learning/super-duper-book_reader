-- ───────────────────────────────────────────────────────────────────────────
-- 003 · Shelf sections (genres).
--
-- books.genres (text[]) already exists. This adds genre_source, so Bookwise
-- knows which books still need sorting and never overwrites a section the
-- reader picked by hand:
--   null     not sorted yet (the app sorts it on the reader's next visit)
--   'auto'   sorted by Bookwise from library subject headings
--   'manual' picked by the reader
--
-- No new policies: "Owner manages books" already limits every read and write
-- of these columns to the book's owner. Safe to re-run.
--
-- Applied to the live project on 2026-12-16.
-- ───────────────────────────────────────────────────────────────────────────

alter table public.books add column if not exists genre_source text;

alter table public.books drop constraint if exists books_genre_source_check;
alter table public.books add constraint books_genre_source_check
  check (genre_source is null or genre_source in ('auto', 'manual'));
