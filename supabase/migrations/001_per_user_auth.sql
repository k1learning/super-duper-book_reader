-- ───────────────────────────────────────────────────────────────────────────
-- 001 · Per-user accounts: every book, note, and PDF belongs to one user.
--
-- Run once in Supabase → SQL Editor, right before deploying the app code
-- that adds login (the new code needs the file_path column; the old code
-- stops working once the open policies are gone). Safe to re-run. It replaces the old "anyone can read and write
-- everything" policies with owner-only policies and makes the PDF bucket
-- private.
--
-- Existing books have no owner (user_id is null) and will be hidden from
-- everyone until you claim them. See STEP 5 at the bottom.
--
-- Applied to the live project on 2026-12-15.
-- ───────────────────────────────────────────────────────────────────────────

begin;

-- ── 1. Columns ────────────────────────────────────────────────────────────

-- Storage path of the PDF inside the private "book-files" bucket.
alter table public.books add column if not exists file_path text;

-- New rows default to the signed-in user.
alter table public.books alter column user_id set default auth.uid();

-- Backfill file_path for books uploaded before this migration, from their
-- old public URL (…/storage/v1/object/public/book-files/<path>).
update public.books
set file_path = regexp_replace(file_url, '^.*/storage/v1/object/public/book-files/', '')
where file_path is null
  and file_url like '%/storage/v1/object/public/book-files/%';

create index if not exists books_user_id_idx on public.books(user_id);
create index if not exists books_file_path_idx on public.books(file_path);

-- ── 2. Table policies: owner only ─────────────────────────────────────────

alter table public.books        enable row level security;
alter table public.notes        enable row level security;
alter table public.canvas_notes enable row level security;

drop policy if exists "Public read books"   on public.books;
drop policy if exists "Public write books"  on public.books;
drop policy if exists "Public read notes"   on public.notes;
drop policy if exists "Public write notes"  on public.notes;
drop policy if exists "Public read cnotes"  on public.canvas_notes;
drop policy if exists "Public write cnotes" on public.canvas_notes;

-- Older setups used these names for the same open policies.
drop policy if exists "Public Access Books"  on public.books;
drop policy if exists "Public Access Notes"  on public.notes;
drop policy if exists "Public Access Canvas" on public.canvas_notes;

drop policy if exists "Owner manages books"        on public.books;
drop policy if exists "Owner manages notes"        on public.notes;
drop policy if exists "Owner manages canvas notes" on public.canvas_notes;

create policy "Owner manages books" on public.books
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "Owner manages notes" on public.notes
  for all to authenticated
  using (exists (select 1 from public.books b where b.id = notes.book_id and b.user_id = auth.uid()))
  with check (exists (select 1 from public.books b where b.id = notes.book_id and b.user_id = auth.uid()));

create policy "Owner manages canvas notes" on public.canvas_notes
  for all to authenticated
  using (exists (select 1 from public.books b where b.id = canvas_notes.book_id and b.user_id = auth.uid()))
  with check (exists (select 1 from public.books b where b.id = canvas_notes.book_id and b.user_id = auth.uid()));

-- ── 3. Storage: private PDFs, each user in their own folder ───────────────

update storage.buckets
set public = false,
    file_size_limit = 52428800,
    allowed_mime_types = array['application/pdf']
where id = 'book-files';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('book-files', 'book-files', false, 52428800, array['application/pdf'])
on conflict (id) do nothing;

drop policy if exists "Public Access Files"      on storage.objects;
drop policy if exists "Public read book-files"   on storage.objects;
drop policy if exists "Public write book-files"  on storage.objects;
drop policy if exists "Owner reads book-files"   on storage.objects;
drop policy if exists "Owner uploads book-files" on storage.objects;
drop policy if exists "Owner deletes book-files" on storage.objects;

-- Read/delete: files in your own folder, or older files linked to a book you own.
create policy "Owner reads book-files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'book-files'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from public.books b where b.file_path = storage.objects.name and b.user_id = auth.uid())
    )
  );

create policy "Owner deletes book-files" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'book-files'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from public.books b where b.file_path = storage.objects.name and b.user_id = auth.uid())
    )
  );

-- Upload: only into your own folder (<user id>/...).
create policy "Owner uploads book-files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'book-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Covers stay publicly readable (they're just images), but only signed-in
-- users can upload, and only into their own folder.
drop policy if exists "Public Access Covers"     on storage.objects;
drop policy if exists "Public write book-covers" on storage.objects;
drop policy if exists "Public reads book-covers" on storage.objects;

create policy "Public reads book-covers" on storage.objects
  for select to public
  using (bucket_id = 'book-covers');

drop policy if exists "Owner uploads book-covers" on storage.objects;
drop policy if exists "Owner deletes book-covers" on storage.objects;

create policy "Owner uploads book-covers" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'book-covers' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Owner deletes book-covers" on storage.objects
  for delete to authenticated
  using (bucket_id = 'book-covers' and (storage.foldername(name))[1] = auth.uid()::text);

commit;

-- ── 4. Check ──────────────────────────────────────────────────────────────
-- select id, title, user_id, file_path from public.books order by added_at desc;

-- ── 5. Claim your existing books (run once, after you sign up) ────────────
-- Find your user id in Supabase → Authentication → Users, then:
--
--   update public.books set user_id = '<your-user-id>' where user_id is null;
