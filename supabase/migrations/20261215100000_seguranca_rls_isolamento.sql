-- Auditoria de segurança 15/12/2026 — etapa 1 (banco).
-- Fecha: troca de empresa/cargo pelo próprio usuário (C1), tabela customers aberta (C2),
-- notifications aberta ao público (C3), plano/módulos/bloqueio alteráveis pelo cliente (C5)
-- e inserção anônima de leads (M2). O servidor (service role) não é afetado: as travas
-- abaixo só valem quando há um usuário logado (auth.uid() não nulo).

begin;

-- ---------------------------------------------------------------- C3 · notifications
drop policy if exists "Liberar_Tudo" on public.notifications;
drop policy if exists notifications_insert_propria on public.notifications;
drop policy if exists notifications_delete_propria on public.notifications;
create policy notifications_insert_propria on public.notifications
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy notifications_delete_propria on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.notifications from anon;

-- ---------------------------------------------------------------- C2 · customers (legada, sem uso no código)
drop policy if exists "Allow all for authenticated users" on public.customers;
drop policy if exists "Permitir leitura de clientes para todos os logados" on public.customers;
revoke all on public.customers from anon, authenticated;

-- ---------------------------------------------------------------- M2 · leads anônimos
drop policy if exists "Permitir Portal" on public.leads;

-- ---------------------------------------------------------------- C1 · profiles
-- Políticas ALL antigas aceitavam "id = auth.uid()" no WITH CHECK: o usuário gravava
-- qualquer empresa_id/cargo no próprio perfil.
drop policy if exists "Isolamento Profiles" on public.profiles;
drop policy if exists proprio_perfil on public.profiles;
drop policy if exists profiles_update_equipe on public.profiles;
-- Diretor e gerente editam a equipe da própria empresa (tela Equipe).
create policy profiles_update_equipe on public.profiles
  for update to authenticated
  using (empresa_id = (select meu_empresa_id()) and (select meu_cargo()) in ('diretor', 'gerente'))
  with check (empresa_id = (select meu_empresa_id()));

create or replace function public.fn_profiles_protege_campos()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  cargo_ator text;
begin
  if uid is null then return new; end if; -- servidor / SQL direto
  if new.id is distinct from old.id or new.empresa_id is distinct from old.empresa_id then
    raise exception 'Não é permitido trocar a empresa do usuário.' using errcode = '42501';
  end if;
  select cargo into cargo_ator from public.profiles where id = uid;
  if (new.cargo is distinct from old.cargo or new.status is distinct from old.status
      or new.plano is distinct from old.plano or new.desativado_em is distinct from old.desativado_em)
     and coalesce(cargo_ator, '') <> 'diretor' then
    raise exception 'Só o diretor altera cargo ou status.' using errcode = '42501';
  end if;
  if old.id <> uid and coalesce(cargo_ator, '') not in ('diretor', 'gerente') then
    raise exception 'Sem permissão para editar outro usuário.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_profiles_protege_campos on public.profiles;
create trigger trg_profiles_protege_campos before update on public.profiles
  for each row execute function public.fn_profiles_protege_campos();

-- ---------------------------------------------------------------- C5 · empresas
-- O navegador segue podendo gravar nome, logo, cor, notas fiscais e configurações
-- (ex.: modulos.pulse_etapas_fabricacao, modulos.midia_aniversario_alerta_dias).
-- Cobrança, plano, parceiro e os interruptores de módulos ficam só para o servidor.
drop policy if exists empresas_deny_all on public.empresas; -- era PERMISSIVE com false: não bloqueava nada

create or replace function public.fn_empresas_protege_campos()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  editaveis constant text[] := array['pulse_etapas_fabricacao', 'midia_aniversario_alerta_dias'];
  k text;
begin
  if auth.uid() is null then return new; end if; -- servidor / SQL direto
  if new.id is distinct from old.id
     or new.plano is distinct from old.plano
     or new.status is distinct from old.status
     or new.bloqueio_cobranca_em is distinct from old.bloqueio_cobranca_em
     or new.parceiro_id is distinct from old.parceiro_id
     or new.canal_origem is distinct from old.canal_origem
     or new.cancelado_em is distinct from old.cancelado_em
     or new.origem is distinct from old.origem
     or new.max_clientes is distinct from old.max_clientes
     or new.max_usuarios is distinct from old.max_usuarios then
    raise exception 'Plano, status e cobrança só podem ser alterados pela WeGrow.' using errcode = '42501';
  end if;
  for k in
    select jsonb_object_keys(coalesce(old.modulos, '{}'::jsonb))
    union
    select jsonb_object_keys(coalesce(new.modulos, '{}'::jsonb))
  loop
    if k <> all(editaveis) and (old.modulos -> k) is distinct from (new.modulos -> k) then
      raise exception 'Módulo "%" só pode ser alterado pela WeGrow.', k using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists trg_empresas_protege_campos on public.empresas;
create trigger trg_empresas_protege_campos before update on public.empresas
  for each row execute function public.fn_empresas_protege_campos();

-- Higiene: tabela sem RLS (sem permissão para usuários, mas fica fechada por padrão)
alter table public.mrr_snapshots_mensais enable row level security;

commit;

notify pgrst, 'reload schema';
