insert into storage.buckets (id, name, public) values
  ('avatars','avatars',true),
  ('attachments','attachments',false),
  ('project-files','project-files',false);

create policy avatars_public_read on storage.objects for select using (bucket_id = 'avatars');
create policy avatars_owner_write on storage.objects for all using (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1]) with check (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1]);
create policy files_owner on storage.objects for all using (bucket_id in ('attachments','project-files') and auth.uid()::text = (storage.foldername(name))[1]) with check (bucket_id in ('attachments','project-files') and auth.uid()::text = (storage.foldername(name))[1]);