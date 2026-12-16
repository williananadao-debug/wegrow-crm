-- Fotos de visitas e arquivos de obras deixam de ser públicos: abrem por link temporário
-- (/api/arquivos/assinar confere a empresa pela pasta). Aplicar SÓ depois do deploy do código.
update storage.buckets set public = false where id in ('visitas', 'obras-arquivos');
