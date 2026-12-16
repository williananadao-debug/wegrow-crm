-- Campanhas de prospecção da WeGrow (God Mode → Campanhas). Genérico por produto
-- (Pulse, OPEC, Rastreio...). Só tabelas novas — não mexe em nada existente.

create table if not exists public.wegrow_campanhas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  produto text,                         -- ex.: Pulse
  pitch text,                           -- o que oferecemos, dores, prova, CTA (base pra IA)
  assinatura text,                      -- nome/cargo/telefone que assina os e-mails
  status text not null default 'rascunho' check (status in ('rascunho','ativa','pausada','encerrada')),
  limite_diario int not null default 20 check (limite_diario between 1 and 200),
  dias_lembrete int[] not null default '{3,7}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wegrow_campanha_contatos (
  id uuid primary key default gen_random_uuid(),
  campanha_id uuid not null references public.wegrow_campanhas(id) on delete cascade,
  prospect_id uuid references public.wegrow_prospects(id) on delete set null,
  empresa text not null,
  cidade text,
  segmento text,
  contexto text,                        -- o que fabrica/faz, porte, observações
  site text,
  email text,
  instagram text,
  telefone text,
  fit smallint check (fit between 1 and 5),
  status text not null default 'novo' check (status in ('novo','pronto','aprovado','enviado','respondeu','interessado','sem_interesse','descadastrou','erro')),
  etapa smallint not null default 0,    -- quantos e-mails já saíram (1 = 1º contato, 2-3 = lembretes)
  email_assunto text,
  email_corpo text,
  lembretes text[] not null default '{}',
  instagram_msg text,
  roteiro_ligacao text,
  instagram_enviado_em timestamptz,
  ultimo_envio_em timestamptz,
  proximo_envio_em timestamptz,
  envios jsonb not null default '[]',   -- [{etapa, em, resend_id}]
  erro text,
  token_saida uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists wegrow_campanha_contatos_campanha on public.wegrow_campanha_contatos(campanha_id, status);
create index if not exists wegrow_campanha_contatos_envio on public.wegrow_campanha_contatos(proximo_envio_em) where status in ('aprovado','enviado');
create unique index if not exists wegrow_campanha_contatos_token on public.wegrow_campanha_contatos(token_saida);

-- Lista global de quem pediu pra não receber mais (vale pra todas as campanhas).
create table if not exists public.wegrow_campanha_descadastros (
  email text primary key,
  origem uuid,
  created_at timestamptz not null default now()
);

alter table public.wegrow_campanhas enable row level security;
alter table public.wegrow_campanha_contatos enable row level security;
alter table public.wegrow_campanha_descadastros enable row level security;
grant all on public.wegrow_campanhas, public.wegrow_campanha_contatos, public.wegrow_campanha_descadastros to service_role;
