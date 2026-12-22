-- 031 · Sucursales, parte 2 (Fase 1, paso 5b)
-- Reportes por sucursal: cada venta, devolución, compra, gasto, turno y documento fiscal del reporte lleva su sucursal,
-- y el reporte de inventario trae la existencia por bodega. Los gastos guardan la sucursal de quien los registra.
-- Documento fiscal: el emisor lleva la sucursal donde se hizo la venta (dirección y código SII). La numeración sigue
-- siendo una sola por comercio.

alter table public.expenses add column if not exists branch_id uuid references public.branches(id);
update public.expenses e set branch_id = (select branch_id from public.warehouses where id = public._main_wh(e.company_id)) where branch_id is null;
drop trigger if exists expenses_branch on public.expenses;
create trigger expenses_branch before insert on public.expenses for each row execute function public._fill_branch();

do $mig$
declare d text;
begin
  d := pg_get_functiondef('public.report_range(timestamptz,timestamptz)'::regprocedure);
  d := replace(d, $r$jsonb_build_object('id', s.id, 'number', s.number, 'created_at', s.created_at,$r$, $r$jsonb_build_object('id', s.id, 'number', s.number, 'created_at', s.created_at, 'branch_id', s.branch_id,$r$);
  d := replace(d, $r$jsonb_build_object('id', n.id, 'number', n.number, 'created_at', n.created_at,$r$, $r$jsonb_build_object('id', n.id, 'number', n.number, 'created_at', n.created_at, 'branch_id', n.branch_id,$r$);
  d := replace(d, $r$jsonb_build_object('number', x.number, 'created_at', x.created_at,$r$, $r$jsonb_build_object('number', x.number, 'created_at', x.created_at, 'branch_id', x.branch_id,$r$);
  d := replace(d, $r$jsonb_build_object('created_at', e.created_at,$r$, $r$jsonb_build_object('created_at', e.created_at, 'branch_id', e.branch_id,$r$);
  d := replace(d, $r$jsonb_build_object('user_id', t.user_id, 'opened_at', t.opened_at,$r$, $r$jsonb_build_object('user_id', t.user_id, 'branch_id', t.branch_id, 'opened_at', t.opened_at,$r$);
  d := replace(d, $r$jsonb_build_object('created_at', f.created_at, 'doc_type', f.doc_type,$r$,
    $r$jsonb_build_object('created_at', f.created_at, 'branch_id', coalesce((select s.branch_id from public.sales s where s.id = f.sale_id), (select n.branch_id from public.credit_notes n where n.id = f.credit_note_id)), 'doc_type', f.doc_type,$r$);
  d := replace(d, $r$    'suppliers', case$r$, $r$    'branches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'is_main', b.is_main, 'active', b.active) order by b.is_main desc, b.name) from public.branches b where b.company_id = c), '[]'),
    'suppliers', case$r$);
  if (select count(*) from regexp_matches(d, '''branch_id''', 'g')) <> 6 or d !~ '''branches''' then raise exception 'report_range: no se pudo adaptar'; end if;
  execute d;

  d := pg_get_functiondef('public.report_now()'::regprocedure);
  d := replace(d, $r$    'customers', coalesce($r$, $r$    'stock', coalesce((select jsonb_agg(jsonb_build_object('product_id', s.product_id, 'warehouse_id', s.warehouse_id, 'qty', s.qty)) from public.product_stock s where s.company_id = c and s.qty <> 0), '[]'),
    'warehouses', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'branch_id', w.branch_id, 'name', w.name)) from public.warehouses w where w.company_id = c), '[]'),
    'customers', coalesce($r$);
  if d !~ '''warehouses''' then raise exception 'report_now: no se pudo adaptar'; end if;
  execute d;

  d := pg_get_functiondef('public._fiscal_simulate(uuid)'::regprocedure);
  d := replace(d, 'v_tot jsonb; v_ref jsonb;', 'v_tot jsonb; v_ref jsonb; v_br jsonb;');
  d := replace(d, $r$  v_payload := jsonb_build_object('pais', co.country, 'tipo', d.doc_type,$r$,
    $r$  select jsonb_build_object('nombre', b.name, 'casa_matriz', b.is_main, 'direccion', coalesce(b.address, co.address), 'comuna', coalesce(b.comuna, co.comuna), 'ciudad', coalesce(b.city, co.city), 'codigo_sii', b.sii_code)
    into v_br from public.branches b
    where b.id = coalesce((select s.branch_id from public.sales s where s.id = d.sale_id), (select n.branch_id from public.credit_notes n where n.id = d.credit_note_id));
  v_payload := jsonb_build_object('pais', co.country, 'tipo', d.doc_type,$r$);
  d := replace(d, $r$'direccion', co.address, 'comuna', co.comuna, 'ciudad', co.city),$r$, $r$'direccion', co.address, 'comuna', co.comuna, 'ciudad', co.city, 'sucursal', v_br),$r$);
  if (select count(*) from regexp_matches(d, 'v_br', 'g')) <> 3 then raise exception '_fiscal_simulate: no se pudo adaptar'; end if;
  execute d;
end $mig$;
