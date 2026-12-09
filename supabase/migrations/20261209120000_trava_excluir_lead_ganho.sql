-- Lead em "ganho" (venda fechada) só pode ser excluído pelo diretor (gerente também não: o caso
-- abaixo foi feito por um gerente).
-- Caso real (09/12/2026): um gerente comercial da Demais FM moveu um lead para ganho com valor zero e depois
-- o excluiu; a venda sumiu dos relatórios e da OPEC. As políticas de DELETE existentes são
-- PERMISSIVE e uma delas ("Isolamento Leads", FOR ALL) já liberava qualquer usuário da empresa,
-- então "leads_delete_diretor" não restringia nada. Uma política RESTRICTIVE é somada (AND) a
-- todas as outras. A service role (APIs do servidor, ex.: /api/pulse/excluir-venda, só diretor)
-- não passa por RLS e segue igual.
DROP POLICY IF EXISTS leads_delete_ganho_so_gestor ON public.leads;
CREATE POLICY leads_delete_ganho_so_gestor ON public.leads
  AS RESTRICTIVE
  FOR DELETE
  TO authenticated
  USING (
    status IS DISTINCT FROM 'ganho'
    OR (SELECT public.meu_cargo()) = 'diretor'
  );
