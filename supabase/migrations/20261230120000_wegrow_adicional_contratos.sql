-- Adicional por contrato eletrônico assinado (custo do DocuSeal repassado ao cliente da WeGrow).
-- clientes_wegrow.preco_por_contrato > 0 liga; o cron nf-wegrow lança no último dia do mês.
alter table public.clientes_wegrow add column if not exists preco_por_contrato numeric(10,2) not null default 0;

create table if not exists public.wegrow_adicionais (
  id bigserial primary key,
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  competencia text not null,            -- mensalidade que recebe o adicional (AAAA-MM)
  tipo text not null default 'contratos',
  periodo_de timestamptz not null,      -- contratos assinados depois disso...
  periodo_ate timestamptz not null,     -- ...até isso (o próximo período começa aqui)
  quantidade integer not null default 0,
  valor_unitario numeric(10,2) not null,
  valor_total numeric(10,2) not null,
  asaas_payment_id text,
  status text not null default 'pendente', -- pendente | aplicado | sem_contratos | erro
  erro text,
  criado_em timestamptz not null default now(),
  unique (empresa_id, competencia, tipo)
);
-- Só o servidor (service role) lê e grava
alter table public.wegrow_adicionais enable row level security;
