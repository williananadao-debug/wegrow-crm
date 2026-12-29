-- Tabela de preços do Rastreio (planos com mensalidade e faixa de adesão) e o plano/adesão de cada cliente.
alter table public.rastreio_cobranca_config add column if not exists planos jsonb not null default '[]'::jsonb;
alter table public.rastreio_clientes add column if not exists plano text;
alter table public.rastreio_clientes add column if not exists valor_adesao numeric(12,2);

-- STEIL (29/12/2026, passado pelo Ruan): 49,90 instalação simples, 59,90 com bloqueio;
-- adesão de 220 a 300 conforme o tipo de instalação e a negociação do vendedor.
insert into public.rastreio_cobranca_config (empresa_id, planos, updated_at)
values ('a831842e-6117-419e-8c36-8627a6e51ea5', '[
  {"id":"simples","nome":"Instalação simples","mensalidade":49.90,"bloqueio":false,"adesao_min":220,"adesao_max":300},
  {"id":"bloqueio","nome":"Com bloqueio","mensalidade":59.90,"bloqueio":true,"adesao_min":220,"adesao_max":300}
]'::jsonb, now())
on conflict (empresa_id) do update set planos = excluded.planos, updated_at = now();
