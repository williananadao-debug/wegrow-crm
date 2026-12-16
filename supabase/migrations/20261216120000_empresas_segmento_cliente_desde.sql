-- Segmento e data de fechamento das empresas (16/12/2026) — base das metas comerciais
-- ("x emissoras novas, y fábricas novas no mês") no Financeiro do Console.
-- Aditivo: duas colunas novas em empresas, preenchidas para as atuais, e um gatilho que grava
-- cliente_desde sozinho quando a empresa vira cliente.

alter table public.empresas
  add column if not exists segmento text
    check (segmento in ('emissora', 'fabrica', 'comercio', 'construcao', 'agro', 'servicos', 'outros')),
  add column if not exists cliente_desde date;

-- Segmento das empresas atuais, deduzido dos módulos que cada uma usa. O que não dá para
-- deduzir fica vazio e aparece como "sem segmento" para definir na tela.
update public.empresas set segmento = case
    when modulos->>'setor' = 'radio' or modulos->>'opec' = 'true' then 'emissora'
    when modulos->>'pulse' = 'true' then 'fabrica'
    when modulos->>'obras' = 'true' then 'construcao'
    when modulos->>'cdl' = 'true' or modulos->>'veiculos' = 'true' then 'comercio'
  end
 where segmento is null;

-- Clientes atuais: data de criação no sistema ou o 1º pagamento, o que vier antes
-- (a tabela de pagamentos só começou em nov/2026, então quase sempre vale a criação).
update public.empresas e
   set cliente_desde = least(e.created_at::date, coalesce(
         (select min(p.pago_em) from public.wegrow_pagamentos p where p.empresa_id = e.id), e.created_at::date))
 where e.status = 'ativa'
   and coalesce(e.modulos->>'demo', 'false') <> 'true'
   and e.cliente_desde is null;

-- Daqui pra frente: virou cliente (status ativa, fora demo) sem data → grava hoje.
create or replace function public.empresas_marca_cliente_desde()
returns trigger language plpgsql as $$
begin
  if new.status = 'ativa'
     and coalesce(new.modulos->>'demo', 'false') <> 'true'
     and new.cliente_desde is null then
    new.cliente_desde := current_date;
  end if;
  return new;
end $$;

drop trigger if exists empresas_cliente_desde on public.empresas;
create trigger empresas_cliente_desde
  before insert or update of status, modulos on public.empresas
  for each row execute function public.empresas_marca_cliente_desde();
