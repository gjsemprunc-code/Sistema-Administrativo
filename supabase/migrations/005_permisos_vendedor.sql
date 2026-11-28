-- =====================================================================
-- Caja Clara · Migración 005: el vendedor ve sus propios retiros y gastos del turno
-- (el administrador sigue viendo todos los del comercio).
-- =====================================================================
begin;
create policy expenses_read_own on public.expenses for select to authenticated
  using (company_id = public.my_company() and user_id = auth.uid());
commit;
