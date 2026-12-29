-- Moto (e outros com o positivo do rastreador ligado pela chave): o rastreador só liga com a chave
-- virada e desliga junto com o veículo. Marcado, o sistema não gera alerta de bateria cortada /
-- sem energia nem de "rastreador sem sinal" ao desligar (é o funcionamento normal).
alter table public.rastreio_veiculos add column if not exists alimentacao_pela_chave boolean not null default false;
