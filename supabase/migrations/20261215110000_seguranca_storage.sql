-- Auditoria de segurança 15/12/2026 — etapa 2 (storage).
-- contratos: era público com política ALL para anônimos (listar, baixar, trocar, apagar).
-- notas-fiscais: público por URL. Os dois viram privados; o app abre por link temporário
-- (/api/arquivos/assinar). avatars: anônimo podia subir/trocar/apagar. obras-arquivos:
-- anônimo listava tudo.

begin;

update storage.buckets set public = false where id in ('contratos', 'notas-fiscais');

-- contratos ------------------------------------------------------------------
drop policy if exists "Public Access" on storage.objects;
drop policy if exists contratos_insert_mesma_empresa on storage.objects;
drop policy if exists contratos_select_mesma_empresa on storage.objects;
drop policy if exists contratos_delete_mesma_empresa on storage.objects;
create policy contratos_insert_mesma_empresa on storage.objects for insert to authenticated
  with check (bucket_id = 'contratos' and (storage.foldername(name))[1] = (select meu_empresa_id())::text);
create policy contratos_select_mesma_empresa on storage.objects for select to authenticated
  using (bucket_id = 'contratos' and (storage.foldername(name))[1] = (select meu_empresa_id())::text);
create policy contratos_delete_mesma_empresa on storage.objects for delete to authenticated
  using (bucket_id = 'contratos' and (storage.foldername(name))[1] = (select meu_empresa_id())::text);

-- notas-fiscais (insert/update/delete por empresa já existiam) ------------------
drop policy if exists notas_fiscais_bucket_select_mesma_empresa on storage.objects;
create policy notas_fiscais_bucket_select_mesma_empresa on storage.objects for select to authenticated
  using (bucket_id = 'notas-fiscais' and (storage.foldername(name))[1] = (select meu_empresa_id())::text);

-- avatars: continua público para exibir; escrita só do próprio usuário ---------
drop policy if exists "Public Access 1oj01fe_0" on storage.objects;
drop policy if exists "Public Access 1oj01fe_1" on storage.objects;
drop policy if exists "Public Access 1oj01fe_2" on storage.objects;
drop policy if exists "Public Access 1oj01fe_3" on storage.objects;
drop policy if exists avatars_insert_proprio on storage.objects;
drop policy if exists avatars_update_proprio on storage.objects;
drop policy if exists avatars_delete_proprio on storage.objects;
drop policy if exists avatars_select_proprio on storage.objects;
create policy avatars_insert_proprio on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and name like (select auth.uid())::text || '-%');
create policy avatars_update_proprio on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name like (select auth.uid())::text || '-%');
create policy avatars_delete_proprio on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and name like (select auth.uid())::text || '-%');
create policy avatars_select_proprio on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and name like (select auth.uid())::text || '-%');

-- obras-arquivos: sem listagem pública (a URL pública do arquivo segue valendo) --
drop policy if exists obras_arquivos_select_publico on storage.objects;
drop policy if exists obras_arquivos_select_mesma_empresa on storage.objects;
create policy obras_arquivos_select_mesma_empresa on storage.objects for select to authenticated
  using (bucket_id = 'obras-arquivos' and (storage.foldername(name))[1] = (select meu_empresa_id())::text);

commit;
