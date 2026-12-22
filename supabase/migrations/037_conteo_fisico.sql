-- 037 · Fase 2, paso 5: conteo físico de inventario.
-- · Un conteo (CF-00001) por bodega, de todos los productos activos o de una categoría; uno abierto por bodega a la vez.
-- · Al anotar cada producto se guarda la existencia que decía el sistema en ese momento (expected). Al aplicar se corrige
--   solo la diferencia contado − expected sobre la existencia actual, para no perder ventas o compras hechas mientras se contaba.
-- · Los productos sin contar no se tocan. Contar, aplicar y anular: administrador e inventario.
-- · El conteo "a ciegas" oculta la existencia del sistema en la pantalla de conteo (la existencia sigue siendo legible en
--   Inventario para estos roles: es una ayuda de procedimiento, no un control de acceso).

alter table public.companies add column if not exists next_count int not null default 1;

create table if not exists public.stock_counts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  number text not null,
  warehouse_id uuid not null references public.warehouses(id),
  category text,
  note text check (note is null or length(note) <= 300),
  blind boolean not null default true,
  status text not null default 'abierto' check (status in ('abierto','aplicado','anulado')),
  user_id uuid not null references public.profiles(id),
  closed_by uuid references public.profiles(id),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (company_id, number)
);
create unique index if not exists stock_counts_one_open on public.stock_counts(warehouse_id) where status = 'abierto';
create index if not exists stock_counts_company on public.stock_counts(company_id, created_at desc);
create index if not exists stock_counts_user on public.stock_counts(user_id);
create index if not exists stock_counts_closed_by on public.stock_counts(closed_by);

create table if not exists public.stock_count_items (
  id uuid primary key default gen_random_uuid(),
  count_id uuid not null references public.stock_counts(id),
  company_id uuid not null references public.companies(id),
  product_id uuid not null references public.products(id),
  counted numeric(14,3) not null check (counted >= 0),
  expected numeric(14,3) not null,
  user_id uuid not null references public.profiles(id),
  counted_at timestamptz not null default now(),
  unique (count_id, product_id)
);
create index if not exists stock_count_items_company on public.stock_count_items(company_id);
create index if not exists stock_count_items_product on public.stock_count_items(product_id);
create index if not exists stock_count_items_user on public.stock_count_items(user_id);

alter table public.stock_counts enable row level security;
alter table public.stock_count_items enable row level security;
revoke all on public.stock_counts, public.stock_count_items from anon, authenticated;
grant select on public.stock_counts, public.stock_count_items to authenticated;
create policy stock_counts_read on public.stock_counts for select to authenticated using (
  (company_id = (select public.my_company()) and (select public.has_role(array['admin','inventario'])) and (select public.has_menu('inventario'))) or (select public.is_super()));
create policy stock_count_items_read on public.stock_count_items for select to authenticated using (
  (company_id = (select public.my_company()) and (select public.has_role(array['admin','inventario'])) and (select public.has_menu('inventario'))) or (select public.is_super()));

create or replace function public._count_guard() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_role(array['admin','inventario']) or not public.has_menu('inventario') then raise exception 'No tienes permiso para esta acción'; end if;
  return public.my_company();
end $$;
revoke all on function public._count_guard() from public, anon, authenticated;

-- abrir un conteo
create or replace function public.open_stock_count(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public._count_guard(); co public.companies; w public.warehouses; k public.stock_counts; v_cat text := nullif(trim(coalesce(p->>'category', '')), '');
begin
  select * into w from public.warehouses where id = (p->>'warehouse_id')::uuid and company_id = v_c;
  if w.id is null or not w.active then raise exception 'Bodega no encontrada'; end if;
  if v_cat is not null and not exists (select 1 from public.products where company_id = v_c and active and category = v_cat) then
    raise exception 'No hay productos activos en la categoría %', v_cat; end if;
  select * into k from public.stock_counts where warehouse_id = w.id and status = 'abierto';
  if k.id is not null then raise exception 'Ya hay un conteo abierto en % (%): termínalo o anúlalo antes de abrir otro', w.name, k.number; end if;
  select * into co from public.companies where id = v_c for update;
  insert into public.stock_counts (company_id, number, warehouse_id, category, note, blind, user_id)
  values (v_c, 'CF-' || lpad(co.next_count::text, 5, '0'), w.id, v_cat, nullif(trim(coalesce(p->>'note', '')), ''), coalesce((p->>'blind')::boolean, true), auth.uid())
  returning * into k;
  update public.companies set next_count = next_count + 1 where id = v_c;
  perform public._log(v_c, 'Abrió el conteo físico ' || k.number || ' en ' || w.name || coalesce(' (categoría ' || v_cat || ')', ' (todos los productos)'));
  return jsonb_build_object('id', k.id, 'number', k.number);
end $$;

-- anotar (o corregir, o borrar con p_qty null) lo contado de un producto
create or replace function public.set_count_item(p_count uuid, p_product uuid, p_qty numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public._count_guard(); k public.stock_counts; pr public.products;
begin
  select * into k from public.stock_counts where id = p_count and company_id = v_c;
  if k.id is null then raise exception 'Conteo no encontrado'; end if;
  if k.status <> 'abierto' then raise exception 'El conteo % ya está %', k.number, k.status; end if;
  select * into pr from public.products where id = p_product and company_id = v_c;
  if pr.id is null or not pr.active then raise exception 'Producto no encontrado'; end if;
  if k.category is not null and pr.category is distinct from k.category then raise exception '% no es de la categoría % de este conteo', pr.name, k.category; end if;
  if p_qty is null then delete from public.stock_count_items where count_id = k.id and product_id = pr.id; return; end if;
  if p_qty < 0 then raise exception 'Cantidad inválida'; end if;
  insert into public.stock_count_items (count_id, company_id, product_id, counted, expected, user_id)
  values (k.id, v_c, pr.id, p_qty, coalesce((select qty from public.product_stock where product_id = pr.id and warehouse_id = k.warehouse_id), 0), auth.uid())
  on conflict (count_id, product_id) do update set counted = excluded.counted, expected = excluded.expected, user_id = excluded.user_id, counted_at = now();
end $$;

-- aplicar: corrige la diferencia contado − esperado sobre la existencia actual de la bodega
create or replace function public.apply_stock_count(p_count uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public._count_guard(); k public.stock_counts; w public.warehouses; x record; v_cur numeric; v_new numeric;
  n int := 0; nd int := 0; v_miss numeric := 0; v_over numeric := 0; v_val bigint := 0;
begin
  select * into k from public.stock_counts where id = p_count and company_id = v_c for update;
  if k.id is null then raise exception 'Conteo no encontrado'; end if;
  if k.status <> 'abierto' then raise exception 'El conteo % ya está %', k.number, k.status; end if;
  select * into w from public.warehouses where id = k.warehouse_id;
  for x in select i.*, p.name, p.cost from public.stock_count_items i join public.products p on p.id = i.product_id where i.count_id = k.id order by p.name loop
    n := n + 1;
    continue when x.counted = x.expected;
    perform 1 from public.products where id = x.product_id for update;
    v_cur := coalesce((select qty from public.product_stock where product_id = x.product_id and warehouse_id = k.warehouse_id), 0);
    v_new := greatest(0, v_cur + (x.counted - x.expected));
    nd := nd + 1;
    if x.counted < x.expected then v_miss := v_miss + (x.expected - x.counted); else v_over := v_over + (x.counted - x.expected); end if;
    v_val := v_val + round((x.counted - x.expected) * x.cost);
    continue when v_new = v_cur;
    update public.products set stock = stock + (v_new - v_cur) where id = x.product_id;
    insert into public.stock_moves (company_id, product_id, qty, reason, ref_type, ref_id, user_id, warehouse_id)
    values (v_c, x.product_id, v_new - v_cur, 'Conteo físico ' || k.number || ': contado ' || x.counted::float8 || ', sistema ' || x.expected::float8, 'count', k.id, auth.uid(), k.warehouse_id);
  end loop;
  if n = 0 then raise exception 'El conteo % no tiene productos contados', k.number; end if;
  update public.stock_counts set status = 'aplicado', closed_by = auth.uid(), closed_at = now() where id = k.id;
  perform public._log(v_c, 'Aplicó el conteo físico ' || k.number || ' en ' || w.name || ': ' || n || ' producto' || case when n > 1 then 's' else '' end || ' contado'
    || case when n > 1 then 's' else '' end || ', ' || nd || ' con diferencia (faltan ' || v_miss::float8 || ', sobran ' || v_over::float8 || ', a costo '
    || case when v_val < 0 then '-' else '' end || '$' || to_char(abs(v_val) / 100.0, 'FM999G999G990D00') || ')');
  return jsonb_build_object('counted', n, 'differences', nd, 'missing', v_miss::float8, 'over', v_over::float8, 'value', v_val);
end $$;

-- anular un conteo abierto sin tocar la existencia
create or replace function public.cancel_stock_count(p_count uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public._count_guard(); k public.stock_counts;
begin
  select * into k from public.stock_counts where id = p_count and company_id = v_c for update;
  if k.id is null then raise exception 'Conteo no encontrado'; end if;
  if k.status <> 'abierto' then raise exception 'El conteo % ya está %', k.number, k.status; end if;
  update public.stock_counts set status = 'anulado', closed_by = auth.uid(), closed_at = now() where id = k.id;
  perform public._log(v_c, 'Anuló el conteo físico ' || k.number || ' (' || (select count(*) || case when count(*) = 1 then ' producto contado' else ' productos contados' end from public.stock_count_items where count_id = k.id) || ', sin cambios en la existencia)');
end $$;

revoke all on function public.open_stock_count(jsonb), public.set_count_item(uuid, uuid, numeric), public.apply_stock_count(uuid), public.cancel_stock_count(uuid) from public, anon;
grant execute on function public.open_stock_count(jsonb), public.set_count_item(uuid, uuid, numeric), public.apply_stock_count(uuid), public.cancel_stock_count(uuid) to authenticated;
