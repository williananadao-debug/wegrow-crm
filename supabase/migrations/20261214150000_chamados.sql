-- Sistema de chamados (POP-03 do manual de processos, 14/12/2026).
-- Cliente abre pelo botão "Ajuda" do sistema; a Operação (N1) ou a YoungTech (N1 das rádios da
-- Carteira Manager) atende; a Diretoria é o N2. Tudo passa pelas rotas /api/chamados,
-- /api/admin/chamados e /api/parceiro/chamados com service role: RLS ligado e SEM policy, então
-- nenhum usuário lê direto do navegador (cliente só vê os da própria empresa via API).

create table if not exists public.chamados (
  id                   bigint generated always as identity primary key,
  empresa_id           uuid not null references public.empresas(id) on delete cascade,
  parceiro_id          uuid references public.parceiros(id) on delete set null,
  atendido_por         text not null default 'wegrow' check (atendido_por in ('wegrow', 'parceiro')),
  aberto_por           uuid,
  aberto_por_nome      text,
  aberto_por_email     text,
  canal                text not null default 'sistema' check (canal in ('sistema', 'whatsapp', 'email', 'telefone')),
  tipo                 text not null default 'duvida' check (tipo in ('duvida', 'dados', 'erro', 'melhoria')),
  prioridade           text not null default 'P3' check (prioridade in ('P1', 'P2', 'P3', 'P4')),
  nivel                text not null default 'N1' check (nivel in ('N1', 'N2')),
  status               text not null default 'novo'
                         check (status in ('novo', 'em_atendimento', 'aguardando_cliente', 'encaminhado_n2', 'resolvido', 'fechado')),
  assunto              text not null,
  tela                 text,
  navegador            text,
  responsavel_email    text,
  prazo_resposta       timestamptz,
  prazo_solucao        timestamptz,
  pausado_em           timestamptz,
  primeira_resposta_em timestamptz,
  resolvido_em         timestamptz,
  fechado_em           timestamptz,
  solucao              text,
  nota_satisfacao      smallint check (nota_satisfacao between 1 and 5),
  nao_lido_cliente     boolean not null default false,
  nao_lido_suporte     boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists chamados_empresa_idx on public.chamados (empresa_id, created_at desc);
create index if not exists chamados_fila_idx on public.chamados (status, prazo_resposta);
create index if not exists chamados_parceiro_idx on public.chamados (parceiro_id) where parceiro_id is not null;

create table if not exists public.chamado_mensagens (
  id          bigint generated always as identity primary key,
  chamado_id  bigint not null references public.chamados(id) on delete cascade,
  autor_tipo  text not null check (autor_tipo in ('cliente', 'suporte', 'parceiro', 'sistema')),
  autor_nome  text,
  autor_email text,
  texto       text not null,
  interno     boolean not null default false,  -- nota interna: o cliente nunca vê
  anexos      jsonb not null default '[]'::jsonb, -- [{path, nome, tipo}] no bucket privado "chamados"
  created_at  timestamptz not null default now()
);

create index if not exists chamado_mensagens_chamado_idx on public.chamado_mensagens (chamado_id, created_at);

alter table public.chamados enable row level security;
alter table public.chamado_mensagens enable row level security;

grant select, insert, update, delete on public.chamados, public.chamado_mensagens to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Prints e anexos: bucket privado, lido só por link assinado gerado na API.
insert into storage.buckets (id, name, public)
values ('chamados', 'chamados', false)
on conflict (id) do nothing;

NOTIFY pgrst, 'reload schema';
