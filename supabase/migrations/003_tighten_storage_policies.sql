-- Tighten storage so a reader can only ever reach files in their own folder.
--
-- 1. book-files: the old read/delete policies also allowed any file whose
--    path matched one of *your* book rows. Because you can write any
--    file_path into your own book row, that let a user who knew (or guessed)
--    another user's file path read or delete it. Only the user's own folder
--    ({user_id}/...) is allowed now. The one legacy file outside a user
--    folder was not referenced by any book.
-- 2. book-covers: listing covers was open to everyone. The app no longer
--    uploads covers (they are made on the device), so reading is limited to
--    the owner's folder too.

drop policy if exists "Owner reads book-files" on storage.objects;
create policy "Owner reads book-files" on storage.objects
  for select to authenticated
  using (bucket_id = 'book-files' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Owner deletes book-files" on storage.objects;
create policy "Owner deletes book-files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'book-files' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Public reads book-covers" on storage.objects;
drop policy if exists "Owner reads book-covers" on storage.objects;
create policy "Owner reads book-covers" on storage.objects
  for select to authenticated
  using (bucket_id = 'book-covers' and (storage.foldername(name))[1] = auth.uid()::text);
