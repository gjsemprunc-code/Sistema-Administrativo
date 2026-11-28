-- 013 · Bloqueo en el servidor del resto de las secciones según el menú habilitado:
-- Inicio, Vender, Ventas, Caja, Inventario, Clientes, Usuarios y Configuración.
-- Cada dato se entrega solo si el usuario tiene habilitada alguna sección que lo necesita.
-- Vendedor/administrador con solo "Vender": ve únicamente sus propias ventas (para reimprimir el comprobante).
-- La tasa del día (botón superior) sigue disponible para los administradores: la venta la necesita.

create or replace function public.has_any(p text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from unnest(p) x where public.has_menu(x))
$$;
revoke all on function public.has_any(text[]) from public, anon;
grant execute on function public.has_any(text[]) to authenticated;

-- ===================== tablas =====================
drop policy if exists sales_read on public.sales;
create policy sales_read on public.sales for select to authenticated using (
  (company_id = public.my_company() and ((select public.has_any(array['ventas','clientes','inicio','caja']))
     or (user_id = auth.uid() and (select public.has_menu('vender'))))) or public.is_super());

drop policy if exists sale_items_read on public.sale_items;
create policy sale_items_read on public.sale_items for select to authenticated using (
  (company_id = public.my_company() and ((select public.has_any(array['ventas','clientes','inicio','caja']))
     or ((select public.has_menu('vender')) and exists (select 1 from public.sales s where s.id = sale_items.sale_id and s.user_id = auth.uid())))) or public.is_super());

drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated using (
  (company_id = public.my_company() and ((select public.has_any(array['ventas','clientes','inicio','caja']))
     or ((select public.has_menu('vender')) and exists (select 1 from public.sales s where s.id = payments.sale_id and s.user_id = auth.uid())))) or public.is_super());

drop policy if exists credit_notes_read on public.credit_notes;
create policy credit_notes_read on public.credit_notes for select to authenticated using (
  (company_id = public.my_company() and ((select public.has_any(array['ventas','inicio']))
     or ((select public.has_menu('vender')) and exists (select 1 from public.sales s where s.id = credit_notes.sale_id and s.user_id = auth.uid())))) or public.is_super());

drop policy if exists credit_note_items_read on public.credit_note_items;
create policy credit_note_items_read on public.credit_note_items for select to authenticated using (
  (company_id = public.my_company() and ((select public.has_any(array['ventas','inicio']))
     or ((select public.has_menu('vender')) and exists (select 1 from public.credit_notes n join public.sales s on s.id = n.sale_id
          where n.id = credit_note_items.credit_note_id and s.user_id = auth.uid())))) or public.is_super());

drop policy if exists customers_read on public.customers;
create policy customers_read on public.customers for select to authenticated using (
  (company_id = public.my_company() and (select public.has_any(array['vender','clientes','ventas','inicio']))) or public.is_super());
drop policy if exists customers_ins on public.customers;
create policy customers_ins on public.customers for insert to authenticated with check (
  ((company_id = public.my_company() and credit_limit = 0) or (company_id = public.my_company() and public.is_admin()))
  and (select public.has_any(array['vender','clientes'])));
drop policy if exists customers_admin_upd on public.customers;
create policy customers_admin_upd on public.customers for update to authenticated
  using (company_id = public.my_company() and public.is_admin() and (select public.has_menu('clientes')))
  with check (company_id = public.my_company());

drop policy if exists receipts_read on public.receipts;
create policy receipts_read on public.receipts for select to authenticated using (
  (company_id = public.my_company() and (select public.has_menu('clientes'))) or public.is_super());

drop policy if exists products_read on public.products;
create policy products_read on public.products for select to authenticated using (
  (company_id = public.my_company() and (select public.has_any(array['vender','inventario','compras','config','inicio']))) or public.is_super());
drop policy if exists products_admin_ins on public.products;
create policy products_admin_ins on public.products for insert to authenticated
  with check (company_id = public.my_company() and public.is_admin() and (select public.has_menu('inventario')));
drop policy if exists products_admin_upd on public.products;
create policy products_admin_upd on public.products for update to authenticated
  using (company_id = public.my_company() and public.is_admin() and (select public.has_any(array['inventario','config'])))
  with check (company_id = public.my_company());

drop policy if exists stock_moves_read on public.stock_moves;
create policy stock_moves_read on public.stock_moves for select to authenticated using (
  (company_id = public.my_company() and public.is_admin() and (select public.has_menu('inventario'))) or public.is_super());

drop policy if exists held_rw on public.held_sales;
create policy held_rw on public.held_sales for all to authenticated
  using (company_id = public.my_company() and user_id = auth.uid() and (select public.has_menu('vender')))
  with check (company_id = public.my_company() and user_id = auth.uid() and (select public.has_menu('vender')));

drop policy if exists shifts_read on public.shifts;
create policy shifts_read on public.shifts for select to authenticated using (
  (company_id = public.my_company() and (
     ((select public.has_any(array['caja','inicio'])) and (user_id = auth.uid() or public.is_admin()))
     or (user_id = auth.uid() and (select public.has_menu('vender'))))) or public.is_super());

drop policy if exists expenses_read_own on public.expenses;
create policy expenses_read_own on public.expenses for select to authenticated using (
  company_id = public.my_company() and user_id = auth.uid() and (select public.has_any(array['caja','gastos'])));

-- ===================== funciones =====================
-- Agrega al inicio de cada función la verificación de las secciones que la usan (una sola vez).
do $$
declare
  f record; d text; chk text;
begin
  for f in select * from (values
      ('public.register_sale(jsonb)', array['vender']),
      ('public.create_credit_note(jsonb)', array['ventas','vender']),
      ('public.customer_balance(uuid)', array['vender','clientes']),
      ('public.register_receipt(uuid, text, numeric)', array['clientes']),
      ('public.adjust_stock(uuid, text, numeric, text)', array['inventario']),
      ('public.open_shift(numeric, numeric)', array['vender','caja']),
      ('public.close_shift(jsonb)', array['caja']),
      ('public.force_close_shift(uuid, jsonb)', array['caja']),
      ('public.shift_expected(uuid)', array['caja']),
      ('public.verify_payment(uuid)', array['caja']),
      ('public.create_user(uuid, text, text, text)', array['usuarios']),
      ('public.update_settings(jsonb)', array['config']),
      ('public.add_price_list(text, numeric)', array['config']),
      ('public.set_company_logo(uuid, text)', array['config'])
    ) as t(fn, menus)
  loop
    d := pg_get_functiondef(f.fn::regprocedure);
    if position('/*menu*/' in d) > 0 then continue; end if;
    chk := E'\nbegin\n  /*menu*/ if not public.has_any(array[' || (select string_agg(quote_literal(m), ',') from unnest(f.menus) m)
           || E']) then raise exception ''No tienes permiso para esta acción''; end if;\n';
    if position(E'\nbegin\n' in d) = 0 then raise exception 'No encontré el inicio de %', f.fn; end if;
    d := overlay(d placing chk from position(E'\nbegin\n' in d) for length(E'\nbegin\n'));
    execute d;
  end loop;

  -- retiros y gastos desde el turno: exigen Caja
  d := pg_get_functiondef('public.register_expense(jsonb)'::regprocedure);
  if position('/*menu*/' in d) = 0 then
    d := replace(d, '  select * into co from public.companies where id = v_c;',
      '  /*menu*/ if coalesce((p->>''from_shift'')::boolean, not public.is_admin()) and not public.has_menu(''caja'') then raise exception ''No tienes permiso para esta acción''; end if;' || chr(10) ||
      '  select * into co from public.companies where id = v_c;');
    if position('/*menu*/' in d) = 0 then raise exception 'No se pudo proteger register_expense'; end if;
    execute d;
  end if;
end $$;

create or replace function public.customer_balances() returns table(customer_id uuid, balance bigint)
language sql stable security definer set search_path = '' as $$
  select c.id, public._customer_balance(c.id) from public.customers c
  where c.company_id = public.my_company() and public.has_any(array['clientes','inicio'])
$$;

create or replace function public.product_costs() returns table(id uuid, cost bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.cost from public.products p
  where ((p.company_id = public.my_company() and public.is_admin()) or public.is_super()) and public.has_any(array['inventario','compras','config'])
$$;

-- gestionar usuarios (contraseñas, activar, editar, eliminar, menú): el administrador necesita "Usuarios"
create or replace function public._can_manage(p_target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles t where t.id = p_target and t.role <> 'super' and t.id <> auth.uid()
    and (public.is_super() or (public.is_admin() and public.has_menu('usuarios') and t.role = 'empleado' and t.company_id = public.my_company())))
$$;

-- Caja (administrador): los retiros y gastos registrados en turnos se ven con Caja, aunque Gastos esté bloqueado
drop policy if exists expenses_read on public.expenses;
create policy expenses_read on public.expenses for select to authenticated using (
  (company_id = public.my_company() and public.is_admin()
     and ((select public.has_menu('gastos')) or (shift_id is not null and (select public.has_menu('caja')))))
  or public.is_super());
