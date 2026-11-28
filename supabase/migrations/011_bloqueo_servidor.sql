-- 011 · Bloqueo en el servidor de Compras y Reportes según el menú habilitado
-- (menú del comercio y menú personal del usuario; el super admin siempre tiene acceso).

-- ¿El usuario actual tiene habilitada esta sección?
create or replace function public.has_menu(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.role = 'super' or (
      (c.menus is null or c.menus -> p.role is null or (c.menus -> p.role) ? p_id)
      and (p.menus is null or p.menus ? p_id))
    from public.profiles p left join public.companies c on c.id = p.company_id
    where p.id = auth.uid() and p.active), false)
$$;
revoke all on function public.has_menu(text) from public, anon;
grant execute on function public.has_menu(text) to authenticated;

-- ===== Compras: tablas =====
drop policy if exists purchases_read on public.purchases;
create policy purchases_read on public.purchases for select to authenticated
  using ((company_id = public.my_company() and public.is_admin() and public.has_menu('compras')) or public.is_super());
drop policy if exists purchase_items_read on public.purchase_items;
create policy purchase_items_read on public.purchase_items for select to authenticated
  using ((company_id = public.my_company() and public.is_admin() and public.has_menu('compras')) or public.is_super());
drop policy if exists suppliers_read on public.suppliers;
create policy suppliers_read on public.suppliers for select to authenticated
  using ((company_id = public.my_company() and public.has_menu('compras')) or public.is_super());
drop policy if exists suppliers_admin_ins on public.suppliers;
create policy suppliers_admin_ins on public.suppliers for insert to authenticated
  with check (company_id = public.my_company() and public.is_admin() and public.has_menu('compras'));
drop policy if exists suppliers_admin_upd on public.suppliers;
create policy suppliers_admin_upd on public.suppliers for update to authenticated
  using (company_id = public.my_company() and public.is_admin() and public.has_menu('compras'))
  with check (company_id = public.my_company());

-- ===== Compras: funciones (se agrega la verificación a las existentes) =====
do $$
declare f text; d text;
begin
  foreach f in array array['public.register_purchase(jsonb)', 'public.mark_purchase_paid(uuid)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('has_menu(''compras'')' in d) = 0 then
      d := replace(d, 'if not public.is_admin() then', 'if not public.is_admin() or not public.has_menu(''compras'') then');
      if position('has_menu(''compras'')' in d) = 0 then raise exception 'No se pudo proteger %', f; end if;
      execute d;
    end if;
  end loop;
end $$;

-- ===== Reportes: los datos se entregan solo con la sección habilitada =====
create or replace function public.report_range(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c uuid := public.my_company();
begin
  if not public.is_admin() or not public.has_menu('reportes') then raise exception 'No tienes permiso para ver reportes'; end if;
  if p_to <= p_from or p_to - p_from > interval '400 days' then raise exception 'Elige un rango de hasta un año'; end if;
  return jsonb_build_object(
    'sales', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'number', s.number, 'created_at', s.created_at, 'user_id', s.user_id, 'customer_id', s.customer_id,
        'subtotal', s.subtotal, 'iva', s.iva, 'total', s.total, 'igtf', s.igtf, 'discount', s.discount,
        'sale_items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty, 'price', i.price, 'cost', i.cost, 'tax_rate', i.tax_rate)), '[]') from public.sale_items i where i.sale_id = s.id),
        'payments', (select coalesce(jsonb_agg(jsonb_build_object('method', y.method, 'amount_native', y.amount_native, 'usd', y.usd)), '[]') from public.payments y where y.sale_id = s.id)) order by s.created_at)
      from public.sales s where s.company_id = c and s.created_at >= p_from and s.created_at < p_to), '[]'),
    'credits', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'number', n.number, 'created_at', n.created_at, 'customer_id', n.customer_id, 'subtotal', n.subtotal, 'iva', n.iva, 'total', n.total,
        'credit_note_items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'qty', i.qty, 'price', i.price, 'cost', i.cost, 'tax_rate', i.tax_rate)), '[]') from public.credit_note_items i where i.credit_note_id = n.id)) order by n.created_at)
      from public.credit_notes n where n.company_id = c and n.created_at >= p_from and n.created_at < p_to), '[]'),
    'purchases', case when public.has_menu('compras') then coalesce((select jsonb_agg(jsonb_build_object('number', x.number, 'created_at', x.created_at, 'supplier_id', x.supplier_id, 'supplier_doc', x.supplier_doc, 'total', x.total, 'status', x.status) order by x.created_at)
      from public.purchases x where x.company_id = c and x.created_at >= p_from and x.created_at < p_to), '[]') else '[]'::jsonb end,
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('created_at', e.created_at, 'kind', e.kind, 'category', e.category, 'description', e.description, 'user_id', e.user_id, 'usd', e.usd) order by e.created_at)
      from public.expenses e where e.company_id = c and e.created_at >= p_from and e.created_at < p_to), '[]'),
    'shifts', coalesce((select jsonb_agg(jsonb_build_object('user_id', t.user_id, 'opened_at', t.opened_at, 'closed_at', t.closed_at, 'closed_by', t.closed_by, 'expected', t.expected, 'counted', t.counted) order by t.closed_at)
      from public.shifts t where t.company_id = c and t.status = 'cerrado' and t.closed_at >= p_from and t.closed_at < p_to), '[]'),
    'users', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name)) from public.profiles u where u.company_id = c), '[]'),
    'customers', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'doc', k.doc, 'phone', k.phone)) from public.customers k where k.company_id = c), '[]'),
    'suppliers', case when public.has_menu('compras') then coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name)) from public.suppliers v where v.company_id = c), '[]') else '[]'::jsonb end);
end $$;

create or replace function public.report_now() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c uuid := public.my_company();
begin
  if not public.is_admin() or not public.has_menu('reportes') then raise exception 'No tienes permiso para ver reportes'; end if;
  return jsonb_build_object(
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'category', p.category, 'stock', p.stock, 'prices', p.prices, 'active', p.active, 'cost', p.cost) order by p.name)
      from public.products p where p.company_id = c), '[]'),
    'customers', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'doc', k.doc, 'phone', k.phone, 'balance', public._customer_balance(k.id)))
      from public.customers k where k.company_id = c), '[]'));
end $$;

revoke all on function public.report_range(timestamptz, timestamptz), public.report_now() from public, anon;
grant execute on function public.report_range(timestamptz, timestamptz), public.report_now() to authenticated;
