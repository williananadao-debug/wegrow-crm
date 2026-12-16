-- Financeiro da WeGrow v2 (16/12/2026) — controle mês a mês de PREVISTO × REALIZADO e metas.
--
-- Antes: despesa fixa tinha um único "pago" pra sempre (não dava pra saber se a Vercel de
-- dezembro já foi paga), cliente fora do Asaas (STEIL, Bertotti) não tinha onde registrar o
-- recebimento, e não existia meta nenhuma. Tudo aditivo: nada existente muda de significado.

-- 1) Lançamentos: cliente vinculado (recebimento manual de mensalidade), dia de vencimento
--    dos fixos e encerramento de um fixo (para de contar a partir daquele mês, sem apagar histórico).
alter table public.wegrow_financeiro_lancamentos
  add column if not exists empresa_id uuid references public.empresas(id) on delete set null,
  add column if not exists dia_vencimento smallint check (dia_vencimento between 1 and 31),
  add column if not exists encerrado_em date;

create index if not exists wegrow_financeiro_lancamentos_empresa_idx
  on public.wegrow_financeiro_lancamentos (empresa_id, data) where empresa_id is not null;

-- 2) Baixa mensal dos fixos: uma linha por (fixo, mês) quando aquele mês foi pago/recebido,
--    com o valor que realmente saiu (a conta de luz não é igual todo mês).
create table if not exists public.wegrow_financeiro_baixas (
  id            bigint primary key generated always as identity,
  lancamento_id bigint not null references public.wegrow_financeiro_lancamentos(id) on delete cascade,
  competencia   text not null check (competencia ~ '^\d{4}-\d{2}$'),  -- 'AAAA-MM'
  valor         numeric not null check (valor >= 0),
  pago_em       date not null default current_date,
  created_at    timestamptz not null default now(),
  unique (lancamento_id, competencia)
);
create index if not exists wegrow_financeiro_baixas_comp_idx on public.wegrow_financeiro_baixas (competencia);

-- 3) Metas e orçamento. Vale a partir da competência gravada até aparecer outra mais nova
--    para a mesma chave (definir em janeiro vale pra fevereiro em diante até mudar).
--    chave: receita | despesa | lucro | mrr | saldo_caixa | orc:<categoria>
create table if not exists public.wegrow_financeiro_metas (
  id          bigint primary key generated always as identity,
  competencia text not null check (competencia ~ '^\d{4}-\d{2}$'),
  chave       text not null,
  valor       numeric not null,
  updated_at  timestamptz not null default now(),
  unique (competencia, chave)
);

-- Só service role (via /api/admin/financeiro), igual à tabela de lançamentos.
alter table public.wegrow_financeiro_baixas enable row level security;
alter table public.wegrow_financeiro_metas  enable row level security;
grant select, insert, update, delete on public.wegrow_financeiro_baixas, public.wegrow_financeiro_metas to service_role;
