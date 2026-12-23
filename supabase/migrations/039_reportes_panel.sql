-- 039 · Fase 2, paso 7: reportes y panel.
-- · report_range: lo pagado de cada compra y, para el administrador con Compras, los productos de las compras del período
--   (compras por proveedor y variación de costos según las facturas de compra).
-- · report_stock_age(p_branch): por producto, existencia, última venta, última entrada y unidades vendidas netas en 30 y 90
--   días (de los movimientos de existencia), de todo el comercio o de las bodegas de una sucursal.

do $mig$
declare d text;
begin
  d := pg_get_functiondef('public.report_range(timestamptz,timestamptz)'::regprocedure);
  d := replace(d, $r$'supplier_doc', x.supplier_doc, 'total', x.total, 'status', x.status)$r$, $r$'supplier_doc', x.supplier_doc, 'total', x.total, 'paid', x.paid, 'status', x.status)$r$);
  d := replace(d, $r$    'expenses_blocked', not public.has_menu('gastos'),$r$,
    $r$    'purchase_items', case when public.has_menu('compras') and public.has_role(array['admin']) then coalesce((select jsonb_agg(jsonb_build_object('created_at', x.created_at, 'branch_id', x.branch_id,
        'supplier_id', x.supplier_id, 'number', x.number, 'product_id', i.product_id, 'name', i.name, 'qty', i.qty, 'cost', i.cost) order by x.created_at, x.number, i.id)
      from public.purchase_items i join public.purchases x on x.id = i.purchase_id where x.company_id = c and x.created_at >= p_from and x.created_at < p_to), '[]') else '[]'::jsonb end,
    'expenses_blocked', not public.has_menu('gastos'),$r$);
  if d !~ '''paid'', x.paid' or d !~ 'purchase_items'', case' then raise exception 'report_range: no se pudo adaptar'; end if;
  execute d;
end $mig$;

create index if not exists stock_moves_product_time on public.stock_moves (product_id, created_at desc);

create or replace function public.report_stock_age(p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c uuid := public.my_company();
begin
  if not public.has_role(array['admin','supervisor']) or not public.has_menu('reportes') then raise exception 'No tienes permiso para ver reportes'; end if;
  if p_branch is not null and not exists (select 1 from public.branches where id = p_branch and company_id = c) then raise exception 'Sucursal no encontrada'; end if;
  return coalesce((
    with w as (select id from public.warehouses where company_id = c and (p_branch is null or branch_id = p_branch)),
    m as (
      select m.product_id,
        max(m.created_at) filter (where m.ref_type = 'sale') last_sale,
        max(m.created_at) filter (where m.qty > 0 and m.ref_type in ('purchase','adjust','transfer','count')) last_in,
        -sum(m.qty) filter (where m.ref_type in ('sale','credit_note') and m.created_at >= now() - interval '30 days') sold30,
        -sum(m.qty) filter (where m.ref_type in ('sale','credit_note') and m.created_at >= now() - interval '90 days') sold90
      from public.stock_moves m where m.company_id = c and m.warehouse_id in (select id from w) group by m.product_id),
    s as (select ps.product_id, sum(ps.qty) qty from public.product_stock ps where ps.warehouse_id in (select id from w) group by ps.product_id)
    select jsonb_agg(jsonb_build_object('id', p.id, 'stock', coalesce(s.qty, 0), 'last_sale', m.last_sale, 'last_in', m.last_in, 'created_at', p.created_at,
      'sold30', coalesce(m.sold30, 0), 'sold90', coalesce(m.sold90, 0)) order by p.name)
    from public.products p left join m on m.product_id = p.id left join s on s.product_id = p.id
    where p.company_id = c and p.active), '[]');
end $$;
revoke all on function public.report_stock_age(uuid) from public, anon;
grant execute on function public.report_stock_age(uuid) to authenticated;
