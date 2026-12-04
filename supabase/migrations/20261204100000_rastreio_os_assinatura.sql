-- Assinatura na tela do celular (substitui o papel): quem assinou, quando, onde e o código de conferência.
-- {nome, documento, em, lat, lng, precisao_m, path (PNG no bucket contratos-assinados), hash (SHA-256 do resumo), dispositivo}
alter table public.rastreio_os add column if not exists assinatura jsonb;
notify pgrst, 'reload schema';
