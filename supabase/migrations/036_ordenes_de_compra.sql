-- 036 · Fase 2, paso 4: órdenes de compra con recepción parcial (caso QA-009).
-- · La orden no toca inventario ni cuentas por pagar. Cada recepción crea una compra normal (register_purchase) ligada a la
--   orden: suma solo lo recibido, actualiza el costo y genera su cuenta por pagar con vencimiento.
-- · No se recibe más de lo pendiente. "Cerrar con faltante" (o anular, si no llegó nada) exige un motivo.
-- · La usan el administrador y compras.

alter table public.companies add column if not exists next_order int not null default 1;

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  number text not null,
  supplier_id uuid not null references public.suppliers(id),
  warehouse_id uuid references public.warehouses(id),
  user_id uuid not null references public.profiles(id),
  expected_date date,
  note text check (note is null or length(note) <= 300),
  status text not null default 'abierta' check (status in ('abierta','parcial','recibida','cerrada','anulada')),
  close_reason text check (close_reason is null or length(close_reason) <= 300),
  total bigint not null default 0,
  created_at timestamptz not null default now(),
  unique (company_id, number)
);
create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.purchase_orders(id),
  company_id uuid not null references public.companies(id),
  product_id uuid not null references public.products(id),
  name text not null,
  qty numeric(14,3) not null check (qty > 0),
  received numeric(14,3) not null default 0 check (received >= 0),
  cost bigint not null check (cost >= 0),
  check (received <= qty)
);
alter table public.purchases add column if not exists order_id uuid references public.purchase_orders(id);
create index if not exists purchase_orders_company on public.purchase_orders(company_id, created_at desc);
create index if not exists purchase_orders_supplier on public.purchase_orders(supplier_id);
create index if not exists purchase_orders_warehouse on public.purchase_orders(warehouse_id);
create index if not exists purchase_orders_user on public.purchase_orders(user_id);
create index if not exists purchase_order_items_order on public.purchase_order_items(order_id);
create index if not exists purchase_order_items_company on public.purchase_order_items(company_id);
create index if not exists purchase_order_items_product on public.purchase_order_items(product_id);
create index if not exists purchases_order on public.purchases(order_id);

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
revoke all on public.purchase_orders, public.purchase_order_items from anon, authenticated;
grant select on public.purchase_orders, public.purchase_order_items to authenticated;
create policy purchase_orders_read on public.purchase_orders for select to authenticated using (
  (company_id = (select public.my_company()) and (select public.has_role(array['admin','compras'])) and (select public.has_menu('compras'))) or (select public.is_super()));
create policy purchase_order_items_read on public.purchase_order_items for select to authenticated using (
  (company_id = (select public.my_company()) and (select public.has_role(array['admin','compras'])) and (select public.has_menu('compras'))) or (select public.is_super()));

-- crear o modificar (mientras no haya llegado nada) una orden de compra
create or replace function public.save_purchase_order(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); co public.companies; o public.purchase_orders; it jsonb; pr public.products; v_q numeric; v_cost bigint; v_total bigint := 0; v_new boolean;
begin
  if not public.has_role(array['admin','compras']) or not public.has_menu('compras') then raise exception 'No tienes permiso para esta acción'; end if;
  if not exists (select 1 from public.suppliers where id = (p->>'supplier_id')::uuid and company_id = v_c) then raise exception 'Elige el proveedor'; end if;
  if jsonb_array_length(coalesce(p->'items', '[]')) = 0 then raise exception 'Agrega productos a la orden'; end if;
  if nullif(p->>'warehouse_id', '') is not null and not exists (select 1 from public.warehouses where id = (p->>'warehouse_id')::uuid and company_id = v_c and active) then
    raise exception 'Bodega no encontrada'; end if;
  v_new := nullif(p->>'id', '') is null;
  if v_new then
    select * into co from public.companies where id = v_c for update;
    insert into public.purchase_orders (company_id, number, supplier_id, warehouse_id, user_id, expected_date, note)
    values (v_c, 'OC-' || lpad(co.next_order::text, 5, '0'), (p->>'supplier_id')::uuid, nullif(p->>'warehouse_id', '')::uuid, auth.uid(),
            nullif(p->>'expected_date', '')::date, nullif(trim(coalesce(p->>'note', '')), ''))
    returning * into o;
    update public.companies set next_order = next_order + 1 where id = v_c;
  else
    select * into o from public.purchase_orders where id = (p->>'id')::uuid and company_id = v_c for update;
    if o.id is null then raise exception 'Orden no encontrada'; end if;
    if o.status <> 'abierta' or exists (select 1 from public.purchase_order_items where order_id = o.id and received > 0) then
      raise exception 'La orden % ya tiene mercancía recibida o está cerrada: no se puede modificar', o.number; end if;
    update public.purchase_orders set supplier_id = (p->>'supplier_id')::uuid, warehouse_id = nullif(p->>'warehouse_id', '')::uuid,
      expected_date = nullif(p->>'expected_date', '')::date, note = nullif(trim(coalesce(p->>'note', '')), '') where id = o.id;
    delete from public.purchase_order_items where order_id = o.id;
  end if;
  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from public.products where id = (it->>'product_id')::uuid and company_id = v_c;
    v_q := (it->>'qty')::numeric; v_cost := (it->>'cost')::bigint;
    if pr.id is null then raise exception 'Producto no encontrado'; end if;
    if v_q is null or v_q <= 0 then raise exception 'Cantidad inválida en %', pr.name; end if;
    if v_cost is null or v_cost < 0 then raise exception 'El costo no puede ser negativo'; end if;
    insert into public.purchase_order_items (order_id, company_id, product_id, name, qty, cost) values (o.id, v_c, pr.id, pr.name, v_q, v_cost);
    v_total := v_total + round(v_q * v_cost);
  end loop;
  update public.purchase_orders set total = v_total where id = o.id;
  perform public._log(v_c, case when v_new then 'Creó' else 'Modificó' end || ' la orden de compra ' || o.number || ' a '
    || (select name from public.suppliers where id = (p->>'supplier_id')::uuid) || ' por $' || to_char(v_total / 100.0, 'FM999G999G990D00'));
  return jsonb_build_object('id', o.id, 'number', o.number, 'total', v_total);
end $$;

-- recibir mercancía de una orden: crea una compra con lo recibido
create or replace function public.receive_purchase_order(p_order uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); o public.purchase_orders; it jsonb; oi public.purchase_order_items; v_q numeric; v_items jsonb := '[]'; r jsonb; v_left numeric;
begin
  if not public.has_role(array['admin','compras']) or not public.has_menu('compras') then raise exception 'No tienes permiso para esta acción'; end if;
  select * into o from public.purchase_orders where id = p_order and company_id = v_c for update;
  if o.id is null then raise exception 'Orden no encontrada'; end if;
  if o.status not in ('abierta','parcial') then raise exception 'La orden % está %: no se puede recibir', o.number, o.status; end if;
  for it in select * from jsonb_array_elements(coalesce(p->'items', '[]')) loop
    v_q := coalesce((it->>'qty')::numeric, 0);
    continue when v_q = 0;
    select * into oi from public.purchase_order_items where id = (it->>'item_id')::uuid and order_id = o.id for update;
    if oi.id is null then raise exception 'Producto no pertenece a la orden'; end if;
    if v_q < 0 then raise exception 'Cantidad inválida en %', oi.name; end if;
    if v_q > oi.qty - oi.received then
      raise exception 'De % solo faltan % por recibir', oi.name, replace(regexp_replace((oi.qty - oi.received)::text, '\.?0+$', ''), '.', ','); end if;
    update public.purchase_order_items set received = received + v_q where id = oi.id;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', oi.product_id, 'qty', v_q, 'cost', coalesce((it->>'cost')::bigint, oi.cost)));
  end loop;
  if jsonb_array_length(v_items) = 0 then raise exception 'Indica cuánto llegó de cada producto'; end if;
  r := public.register_purchase(jsonb_build_object('supplier_id', o.supplier_id, 'supplier_doc', p->>'supplier_doc', 'paid', coalesce((p->>'paid')::boolean, false),
         'due_date', p->>'due_date', 'warehouse_id', coalesce(nullif(p->>'warehouse_id', ''), o.warehouse_id::text), 'items', v_items));
  update public.purchases set order_id = o.id where id = (r->>'id')::uuid;
  select coalesce(sum(qty - received), 0) into v_left from public.purchase_order_items where order_id = o.id;
  update public.purchase_orders set status = case when v_left = 0 then 'recibida' else 'parcial' end where id = o.id returning * into o;
  perform public._log(v_c, 'Recibió mercancía de la orden ' || o.number || ' (compra ' || (r->>'number') || ')' || case when o.status = 'recibida' then ' · orden completa' else '' end);
  return r || jsonb_build_object('order_status', o.status);
end $$;

-- cerrar con faltante (o anular si no llegó nada); el motivo es obligatorio
create or replace function public.close_purchase_order(p_order uuid, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); o public.purchase_orders; v_any boolean;
begin
  if not public.has_role(array['admin','compras']) or not public.has_menu('compras') then raise exception 'No tienes permiso para esta acción'; end if;
  select * into o from public.purchase_orders where id = p_order and company_id = v_c for update;
  if o.id is null then raise exception 'Orden no encontrada'; end if;
  if o.status not in ('abierta','parcial') then raise exception 'La orden % ya está %', o.number, o.status; end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Escribe el motivo (mínimo 5 caracteres)'; end if;
  v_any := exists (select 1 from public.purchase_order_items where order_id = o.id and received > 0);
  update public.purchase_orders set status = case when v_any then 'cerrada' else 'anulada' end, close_reason = left(btrim(p_reason), 300) where id = o.id returning * into o;
  perform public._log(v_c, case when v_any then 'Cerró con faltante' else 'Anuló' end || ' la orden de compra ' || o.number || ': ' || o.close_reason);
  return o.status;
end $$;

revoke all on function public.save_purchase_order(jsonb), public.receive_purchase_order(uuid, jsonb), public.close_purchase_order(uuid, text) from public, anon;
grant execute on function public.save_purchase_order(jsonb), public.receive_purchase_order(uuid, jsonb), public.close_purchase_order(uuid, text) to authenticated;
