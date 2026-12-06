-- 023 · Revisión de seguridad y rendimiento (diciembre 2026)
-- 1) Un vendedor solo lee sus propias ventas (antes la pantalla filtraba, pero la base entregaba las de todo el comercio
--    a quien tuviera Ventas, Caja o Clientes). Con Clientes también ve las ventas asignadas a un cliente (cuentas y crédito).
--    Los ítems, pagos, notas de crédito y documentos fiscales siguen la misma regla.
-- 2) Las políticas evalúan auth.uid(), my_company(), is_admin() e is_super() una sola vez por consulta.
-- 3) Índices en llaves foráneas y funciones internas sin acceso anónimo.

-- ---------- 1) ventas y su detalle ----------
drop policy if exists sales_read on public.sales;
create policy sales_read on public.sales for select to authenticated using (
  (company_id = (select public.my_company()) and (
      ((select public.is_admin()) and (select public.has_any(array['ventas','clientes','inicio','caja'])))
   or (user_id = (select auth.uid()) and (select public.has_any(array['vender','ventas','caja','clientes'])))
   or (customer_id is not null and (select public.has_menu('clientes')))))
  or (select public.is_super()));

-- el detalle es visible si la venta lo es (la subconsulta respeta la política de sales)
drop policy if exists sale_items_read on public.sale_items;
create policy sale_items_read on public.sale_items for select to authenticated using (
  (company_id = (select public.my_company()) and (
      ((select public.is_admin()) and (select public.has_any(array['ventas','clientes','inicio','caja'])))
   or exists (select 1 from public.sales s where s.id = sale_items.sale_id)))
  or (select public.is_super()));

drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated using (
  (company_id = (select public.my_company()) and (
      ((select public.is_admin()) and (select public.has_any(array['ventas','clientes','inicio','caja'])))
   or exists (select 1 from public.sales s where s.id = payments.sale_id)))
  or (select public.is_super()));

drop policy if exists credit_notes_read on public.credit_notes;
create policy credit_notes_read on public.credit_notes for select to authenticated using (
  (company_id = (select public.my_company()) and (
      ((select public.is_admin()) and (select public.has_any(array['ventas','inicio'])))
   or exists (select 1 from public.sales s where s.id = credit_notes.sale_id)))
  or (select public.is_super()));

drop policy if exists credit_note_items_read on public.credit_note_items;
create policy credit_note_items_read on public.credit_note_items for select to authenticated using (
  (company_id = (select public.my_company()) and (
      ((select public.is_admin()) and (select public.has_any(array['ventas','inicio'])))
   or exists (select 1 from public.credit_notes n where n.id = credit_note_items.credit_note_id)))
  or (select public.is_super()));

drop policy if exists fiscal_documents_read on public.fiscal_documents;
create policy fiscal_documents_read on public.fiscal_documents for select to authenticated using (
  (company_id = (select public.my_company()) and (
      ((select public.is_admin()) and (select public.has_any(array['ventas','inicio','reportes'])))
   or (sale_id is not null and exists (select 1 from public.sales s where s.id = fiscal_documents.sale_id))
   or (credit_note_id is not null and exists (select 1 from public.credit_notes n where n.id = fiscal_documents.credit_note_id))))
  or (select public.is_super()));

-- ---------- 2) funciones de las políticas: una vez por consulta ----------
do $$
declare p record; q text; w text; sql text;
  function_wrap constant text[] := array['auth.uid()', 'my_company()', 'is_admin()', 'is_super()'];
  f text;
begin
  for p in select schemaname, tablename, policyname, qual, with_check from pg_policies where schemaname = 'public' loop
    q := p.qual; w := p.with_check;
    foreach f in array function_wrap loop
      if q is not null then q := regexp_replace(q, '(?<!SELECT )(?<![\w.])' || replace(replace(f, '(', '\('), ')', '\)'), '(select ' || f || ')', 'g'); end if;
      if w is not null then w := regexp_replace(w, '(?<!SELECT )(?<![\w.])' || replace(replace(f, '(', '\('), ')', '\)'), '(select ' || f || ')', 'g'); end if;
    end loop;
    if q is distinct from p.qual or w is distinct from p.with_check then
      sql := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
      if q is not null then sql := sql || ' using (' || q || ')'; end if;
      if w is not null then sql := sql || ' with check (' || w || ')'; end if;
      execute sql;
    end if;
  end loop;
end $$;

-- ---------- 3) índices en llaves foráneas ----------
create index if not exists idx_profiles_company on public.profiles(company_id);
create index if not exists idx_shifts_user on public.shifts(user_id);
create index if not exists idx_shifts_closed_by on public.shifts(closed_by);
create index if not exists idx_sales_customer on public.sales(customer_id);
create index if not exists idx_sales_shift on public.sales(shift_id);
create index if not exists idx_sales_user on public.sales(user_id);
create index if not exists idx_sale_items_company on public.sale_items(company_id);
create index if not exists idx_sale_items_product on public.sale_items(product_id);
create index if not exists idx_payments_verified_by on public.payments(verified_by);
create index if not exists idx_credit_notes_authorized_by on public.credit_notes(authorized_by);
create index if not exists idx_credit_notes_customer on public.credit_notes(customer_id);
create index if not exists idx_credit_notes_sale on public.credit_notes(sale_id);
create index if not exists idx_credit_notes_shift on public.credit_notes(shift_id);
create index if not exists idx_credit_notes_user on public.credit_notes(user_id);
create index if not exists idx_credit_note_items_company on public.credit_note_items(company_id);
create index if not exists idx_credit_note_items_product on public.credit_note_items(product_id);
create index if not exists idx_receipts_customer on public.receipts(customer_id);
create index if not exists idx_receipts_shift on public.receipts(shift_id);
create index if not exists idx_receipts_user on public.receipts(user_id);
create index if not exists idx_purchases_supplier on public.purchases(supplier_id);
create index if not exists idx_purchases_user on public.purchases(user_id);
create index if not exists idx_purchase_items_company on public.purchase_items(company_id);
create index if not exists idx_purchase_items_product on public.purchase_items(product_id);
create index if not exists idx_expenses_shift on public.expenses(shift_id);
create index if not exists idx_expenses_user on public.expenses(user_id);
create index if not exists idx_stock_moves_product on public.stock_moves(product_id);
create index if not exists idx_stock_moves_user on public.stock_moves(user_id);
create index if not exists idx_held_sales_user on public.held_sales(user_id);
create index if not exists idx_audit_log_user on public.audit_log(user_id);

-- ---------- funciones internas sin acceso anónimo ----------
do $$
declare f text;
begin
  foreach f in array array['public._fiscal_backoff(int)', 'public._rif_ok(text)', 'public._rut_ok(text)', 'public._fiscal_on_sale()', 'public._fiscal_on_credit_note()'] loop
    if to_regprocedure(f) is not null then
      execute format('revoke all on function %s from public, anon', f);
      execute format('grant execute on function %s to authenticated, service_role', f);
    end if;
  end loop;
end $$;
