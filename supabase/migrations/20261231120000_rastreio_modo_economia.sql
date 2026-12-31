-- Economia de bateria do rastreador (moto/veículo parado muito tempo): ligada pelo painel
-- (Comandos do aparelho). Enquanto true, "sem comunicação" do Traccar não vira aviso.
alter table public.rastreio_veiculos add column if not exists modo_economia boolean not null default false;
