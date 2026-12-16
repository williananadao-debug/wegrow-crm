-- Verificação em duas etapas do God Mode: a leitura direta de clientes_wegrow pelo navegador
-- do admin passa a exigir sessão "aal2" (senha + código do autenticador), igual às rotas /api/admin.
alter policy clientes_wegrow_admin_only on public.clientes_wegrow
  using ((((select auth.jwt()) ->> 'email') = 'willian.anadao@gmail.com') and (((select auth.jwt()) ->> 'aal') = 'aal2'))
  with check ((((select auth.jwt()) ->> 'email') = 'willian.anadao@gmail.com') and (((select auth.jwt()) ->> 'aal') = 'aal2'));
