-- 030 · Sucursales y bodegas (Fase 1, paso 5a)
-- Cada comercio tiene sucursales (locales) y cada sucursal sus bodegas. La existencia se lleva por bodega en
-- product_stock; products.stock sigue siendo el total (suma de las bodegas) para no romper la venta sin conexión ni los
-- reportes. Cada movimiento de existencia (stock_moves) guarda su bodega y un trigger mantiene product_stock al día,
-- así la venta, la compra y la devolución no cambian su forma de descontar o reponer.
-- La bodega de una operación se toma de app.wh (la fija la función que opera) o, si no, de la bodega principal de la
-- sucursal del usuario. Al aplicar: cada comercio queda con "Sucursal principal" y "Bodega principal", y toda su
-- existencia, ventas, turnos, compras, devoluciones y usuarios pasan a ellas.

alter table public.companies add column if not exists max_branches int not null default 1 check (max_branches between 1 and 50);

create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 60),
  address text check (length(address) <= 150), comuna text check (length(comuna) <= 60), city text check (length(city) <= 60),
  phone text check (length(phone) <= 30), sii_code text check (length(sii_code) <= 12),
  is_main boolean not null default false, active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists branches_one_main on public.branches (company_id) where is_main;
create unique index if not exists branches_name on public.branches (company_id, lower(trim(name)));

create table if not exists public.warehouses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 60),
  is_main boolean not null default false, active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists warehouses_one_main on public.warehouses (branch_id) where is_main;
create unique index if not exists warehouses_name on public.warehouses (company_id, lower(trim(name)));

create table if not exists public.product_stock (
  product_id uuid not null references public.products(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  qty numeric(14,3) not null default 0,
  primary key (product_id, warehouse_id)
);
create index if not exists product_stock_wh on public.product_stock (warehouse_id);

do $$ declare t text; begin
  foreach t in array array['branches','warehouses','product_stock'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (company_id = public.my_company() or public.is_super())', t || '_read', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

alter table public.profiles add column if not exists branch_id uuid references public.branches(id);
alter table public.shifts add column if not exists branch_id uuid references public.branches(id);
alter table public.sales add column if not exists branch_id uuid references public.branches(id);
alter table public.sales add column if not exists warehouse_id uuid references public.warehouses(id);
alter table public.purchases add column if not exists branch_id uuid references public.branches(id);
alter table public.purchases add column if not exists warehouse_id uuid references public.warehouses(id);
alter table public.credit_notes add column if not exists branch_id uuid references public.branches(id);
alter table public.credit_notes add column if not exists warehouse_id uuid references public.warehouses(id);
alter table public.stock_moves add column if not exists warehouse_id uuid references public.warehouses(id);
create index if not exists stock_moves_wh on public.stock_moves (warehouse_id);
create index if not exists sales_branch on public.sales (company_id, branch_id, created_at);

-- sucursal y bodega principales de un comercio
create or replace function public._seed_locations(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare co public.companies; b uuid;
begin
  select * into co from public.companies where id = p_company;
  if co.id is null or exists (select 1 from public.branches where company_id = p_company) then return; end if;
  insert into public.branches (company_id, name, address, comuna, city, phone, is_main)
  values (p_company, 'Sucursal principal', left(co.address, 150), left(co.comuna, 60), left(co.city, 60), left(co.phone, 30), true) returning id into b;
  insert into public.warehouses (company_id, branch_id, name, is_main) values (p_company, b, 'Bodega principal', true);
end $$;

create or replace function public._companies_seed_locations() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform public._seed_locations(new.id); return new; end $$;
drop trigger if exists companies_seed_locations on public.companies;
create trigger companies_seed_locations after insert on public.companies for each row execute function public._companies_seed_locations();

select public._seed_locations(id) from public.companies;

-- bodega de la operación en curso
create or replace function public._main_wh(p_company uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select w.id from public.warehouses w join public.branches b on b.id = w.branch_id
  where w.company_id = p_company and b.is_main and w.is_main limit 1
$$;
-- bodega principal de la sucursal del usuario
create or replace function public._user_wh(p_company uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce((select w.id from public.profiles u join public.warehouses w on w.branch_id = u.branch_id and w.is_main
                   where u.id = auth.uid() and u.company_id = p_company), public._main_wh(p_company))
$$;
-- bodega de la operación: la que fijó la función en app.wh o, si no, la del usuario
create or replace function public._default_wh(p_company uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid; s text := nullif(current_setting('app.wh', true), '');
begin
  if s is not null then select id into v from public.warehouses where id = s::uuid and company_id = p_company; end if;
  return coalesce(v, public._user_wh(p_company));
end $$;

-- datos existentes → sucursal y bodega principales
insert into public.product_stock (product_id, warehouse_id, company_id, qty)
select p.id, public._main_wh(p.company_id), p.company_id, p.stock from public.products p
on conflict (product_id, warehouse_id) do nothing;
update public.stock_moves m set warehouse_id = public._main_wh(m.company_id) where warehouse_id is null;
update public.profiles u set branch_id = (select branch_id from public.warehouses where id = public._main_wh(u.company_id))
  where branch_id is null and company_id is not null;
update public.shifts s set branch_id = (select branch_id from public.warehouses where id = public._main_wh(s.company_id)) where branch_id is null;
update public.sales s set warehouse_id = public._main_wh(s.company_id), branch_id = (select branch_id from public.warehouses where id = public._main_wh(s.company_id)) where warehouse_id is null;
update public.purchases s set warehouse_id = public._main_wh(s.company_id), branch_id = (select branch_id from public.warehouses where id = public._main_wh(s.company_id)) where warehouse_id is null;
update public.credit_notes s set warehouse_id = coalesce((select warehouse_id from public.sales x where x.id = s.sale_id), public._main_wh(s.company_id)) where warehouse_id is null;
update public.credit_notes s set branch_id = (select branch_id from public.warehouses where id = s.warehouse_id) where branch_id is null;

-- triggers: cada movimiento lleva su bodega y actualiza la existencia de esa bodega
create or replace function public._stock_moves_wh() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.warehouse_id := coalesce(new.warehouse_id, public._default_wh(new.company_id));
  return new;
end $$;
create or replace function public._stock_moves_apply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.product_stock (product_id, warehouse_id, company_id, qty) values (new.product_id, new.warehouse_id, new.company_id, new.qty)
  on conflict (product_id, warehouse_id) do update set qty = public.product_stock.qty + excluded.qty;
  return null;
end $$;
drop trigger if exists stock_moves_wh on public.stock_moves;
create trigger stock_moves_wh before insert on public.stock_moves for each row execute function public._stock_moves_wh();
drop trigger if exists stock_moves_apply on public.stock_moves;
create trigger stock_moves_apply after insert on public.stock_moves for each row execute function public._stock_moves_apply();

-- ventas, compras y devoluciones: sucursal y bodega
create or replace function public._fill_location() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.warehouse_id := coalesce(new.warehouse_id, public._default_wh(new.company_id));
  new.branch_id := coalesce(new.branch_id, (select branch_id from public.warehouses where id = new.warehouse_id));
  return new;
end $$;
create or replace function public._fill_branch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.branch_id := coalesce(new.branch_id, (select branch_id from public.warehouses where id = public._user_wh(new.company_id)));
  return new;
end $$;
drop trigger if exists sales_location on public.sales;
create trigger sales_location before insert on public.sales for each row execute function public._fill_location();
drop trigger if exists purchases_location on public.purchases;
create trigger purchases_location before insert on public.purchases for each row execute function public._fill_location();
drop trigger if exists credit_notes_location on public.credit_notes;
create trigger credit_notes_location before insert on public.credit_notes for each row execute function public._fill_location();
drop trigger if exists shifts_branch on public.shifts;
create trigger shifts_branch before insert on public.shifts for each row execute function public._fill_branch();

-- usuarios nuevos: sucursal principal
create or replace function public._profiles_branch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.company_id is not null and new.branch_id is null then
    new.branch_id := (select branch_id from public.warehouses where id = public._main_wh(new.company_id)); end if;
  if new.branch_id is not null and not exists (select 1 from public.branches where id = new.branch_id and company_id = new.company_id) then
    raise exception 'La sucursal no pertenece al comercio'; end if;
  return new;
end $$;
drop trigger if exists profiles_branch on public.profiles;
create trigger profiles_branch before insert or update of branch_id, company_id on public.profiles for each row execute function public._profiles_branch();

-- productos nuevos: la existencia entra solo por movimientos (antes se podía crear un producto con existencia sin registro)
-- (sin security definer: current_user debe ser el rol de quien inserta)
create or replace function public._products_stock_ins() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then new.stock := 0; end if;
  return new;
end $$;
create or replace function public._products_stock_init() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.stock <> 0 then
    insert into public.product_stock (product_id, warehouse_id, company_id, qty) values (new.id, public._default_wh(new.company_id), new.company_id, new.stock)
    on conflict (product_id, warehouse_id) do update set qty = excluded.qty;
  end if;
  return null;
end $$;
drop trigger if exists products_stock_ins on public.products;
create trigger products_stock_ins before insert on public.products for each row execute function public._products_stock_ins();
drop trigger if exists products_stock_init on public.products;
create trigger products_stock_init after insert on public.products for each row execute function public._products_stock_init();

-- adaptar las funciones que mueven existencia
do $mig$
declare d text;
begin
  -- venta: valida la existencia de la bodega de la sucursal del vendedor
  d := pg_get_functiondef('public.register_sale(jsonb)'::regprocedure);
  d := replace(d, 'pay jsonb; v_m text; v_pm public.payment_methods;', 'pay jsonb; v_m text; v_pm public.payment_methods; v_wh uuid := public._user_wh(public.my_company()); v_whq numeric;');
  d := regexp_replace(d, E'\nbegin\n', E'\nbegin\n  perform set_config(''app.wh'', coalesce(v_wh::text, ''''), true);\n');
  d := replace(d, $r$if v_qty > pr.stock then raise exception 'Solo hay % disponibles de %', replace(regexp_replace(pr.stock::text, '\.?0+$', ''), '.', ','), pr.name; end if;$r$,
    $r$v_whq := coalesce((select qty from public.product_stock where product_id = pr.id and warehouse_id = v_wh), 0);
    if v_qty > v_whq then raise exception 'Solo hay % disponibles de %', replace(regexp_replace(v_whq::text, '\.?0+$', ''), '.', ','), pr.name; end if;$r$);
  if (select count(*) from regexp_matches(d, 'v_wh', 'g')) <> 7 or d !~ 'v_whq then' then raise exception 'register_sale: no se pudo adaptar'; end if;
  execute d;

  -- devolución: repone en la bodega de la venta
  d := pg_get_functiondef('public.create_credit_note(jsonb)'::regprocedure);
  d := replace(d, '  insert into public.credit_notes (company_id,', E'  perform set_config(''app.wh'', coalesce(s.warehouse_id::text, ''''), true);\n  insert into public.credit_notes (company_id,');
  if d !~ 's.warehouse_id' then raise exception 'create_credit_note: no se pudo adaptar'; end if;
  execute d;

  -- compra: entra a la bodega elegida
  d := pg_get_functiondef('public.register_purchase(jsonb)'::regprocedure);
  d := replace(d, '  select * into co from public.companies where id = v_c for update;',
    $r$  select * into co from public.companies where id = v_c for update;
  if nullif(p->>'warehouse_id', '') is not null and not exists (select 1 from public.warehouses where id = (p->>'warehouse_id')::uuid and company_id = v_c and active) then
    raise exception 'Bodega no encontrada'; end if;
  perform set_config('app.wh', coalesce(nullif(p->>'warehouse_id', ''), ''), true);$r$);
  if d !~ 'Bodega no encontrada' then raise exception 'register_purchase: no se pudo adaptar'; end if;
  execute d;

  -- el súper administrador define cuántas sucursales permite el plan
  d := pg_get_functiondef('public.update_company(uuid,jsonb)'::regprocedure);
  d := replace(d, 'show_receipt = coalesce((p->>''show_receipt'')::boolean, show_receipt)',
    'show_receipt = coalesce((p->>''show_receipt'')::boolean, show_receipt), max_branches = coalesce((p->>''max_branches'')::int, max_branches)');
  if d !~ 'max_branches' then raise exception 'update_company: no se pudo adaptar'; end if;
  execute d;
end $mig$;

-- ajuste de existencia en una bodega
drop function if exists public.adjust_stock(uuid, text, numeric, text);
create or replace function public.adjust_stock(p_product uuid, p_mode text, p_qty numeric, p_reason text, p_warehouse uuid default null) returns numeric
language plpgsql security definer set search_path = '' as $$
declare pr public.products; w public.warehouses; v_cur numeric; v_new numeric;
begin
  /*menu*/ if not public.has_any(array['inventario']) then raise exception 'No tienes permiso para esta acción'; end if;
  if not public.is_admin() then raise exception 'No tienes permiso para esta acción'; end if;
  select * into pr from public.products where id = p_product and company_id = public.my_company() for update;
  if pr.id is null then raise exception 'Producto no encontrado'; end if;
  if p_qty is null or p_qty < 0 then raise exception 'Cantidad inválida'; end if;
  select * into w from public.warehouses where id = coalesce(p_warehouse, public._default_wh(pr.company_id)) and company_id = pr.company_id;
  if w.id is null or not w.active then raise exception 'Bodega no encontrada'; end if;
  v_cur := coalesce((select qty from public.product_stock where product_id = pr.id and warehouse_id = w.id), 0);
  v_new := case p_mode when 'in' then v_cur + p_qty when 'out' then greatest(0, v_cur - p_qty) when 'set' then p_qty else null end;
  if v_new is null then raise exception 'Tipo de ajuste inválido'; end if;
  update public.products set stock = stock + (v_new - v_cur) where id = pr.id;
  insert into public.stock_moves (company_id, product_id, qty, reason, ref_type, user_id, warehouse_id)
  values (pr.company_id, pr.id, v_new - v_cur, 'Ajuste: ' || coalesce(p_reason,'sin motivo'), 'adjust', auth.uid(), w.id);
  perform public._log(pr.company_id, 'Ajustó ' || pr.name || ' en ' || w.name || ': ' || v_cur || ' → ' || v_new || ' (' || coalesce(p_reason,'sin motivo') || ')');
  return v_new;
end $$;

-- traslado entre bodegas del mismo comercio
create or replace function public.transfer_stock(p_product uuid, p_from uuid, p_to uuid, p_qty numeric, p_reason text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); pr public.products; a public.warehouses; b public.warehouses; v_have numeric; v_ref uuid := gen_random_uuid();
begin
  if v_c is null or not public.is_admin() or not public.has_menu('inventario') then raise exception 'No tienes permiso para esta acción'; end if;
  select * into pr from public.products where id = p_product and company_id = v_c for update;
  if pr.id is null then raise exception 'Producto no encontrado'; end if;
  select * into a from public.warehouses where id = p_from and company_id = v_c;
  select * into b from public.warehouses where id = p_to and company_id = v_c;
  if a.id is null or b.id is null then raise exception 'Bodega no encontrada'; end if;
  if a.id = b.id then raise exception 'Elige dos bodegas distintas'; end if;
  if not b.active then raise exception 'La bodega de destino está inactiva'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Cantidad inválida'; end if;
  v_have := coalesce((select qty from public.product_stock where product_id = pr.id and warehouse_id = a.id for update), 0);
  if p_qty > v_have then raise exception 'En % solo hay % de %', a.name, replace(regexp_replace(v_have::text, '\.?0+$', ''), '.', ','), pr.name; end if;
  insert into public.stock_moves (company_id, product_id, qty, reason, ref_type, ref_id, user_id, warehouse_id) values
    (v_c, pr.id, -p_qty, 'Traslado a ' || b.name || coalesce(': ' || nullif(trim(p_reason), ''), ''), 'transfer', v_ref, auth.uid(), a.id),
    (v_c, pr.id,  p_qty, 'Traslado desde ' || a.name || coalesce(': ' || nullif(trim(p_reason), ''), ''), 'transfer', v_ref, auth.uid(), b.id);
  perform public._log(v_c, 'Trasladó ' || p_qty || ' de ' || pr.name || ' de ' || a.name || ' a ' || b.name);
  return v_ref;
end $$;

-- administrar sucursales (dentro del límite del plan) y bodegas
create or replace function public.save_branch(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); co public.companies; old public.branches; r public.branches; v_id uuid := nullif(p->>'id','')::uuid;
  v_name text := trim(coalesce(p->>'name', ''));
begin
  if v_c is null or not public.is_admin() or not public.has_menu('config') then raise exception 'No tienes permiso para esta acción'; end if;
  select * into co from public.companies where id = v_c;
  if length(v_name) < 2 or length(v_name) > 60 then raise exception 'El nombre debe tener entre 2 y 60 caracteres'; end if;
  if exists (select 1 from public.branches where company_id = v_c and lower(trim(name)) = lower(v_name) and id is distinct from v_id) then raise exception 'Ya existe una sucursal con ese nombre'; end if;
  if v_id is null then
    if (select count(*) from public.branches where company_id = v_c) >= co.max_branches then
      raise exception 'Tu plan permite % sucursal(es). Para agregar más, contacta a soporte.', co.max_branches; end if;
    insert into public.branches (company_id, name, address, comuna, city, phone, sii_code)
    values (v_c, v_name, nullif(trim(p->>'address'),''), nullif(trim(p->>'comuna'),''), nullif(trim(p->>'city'),''), nullif(trim(p->>'phone'),''), nullif(trim(p->>'sii_code'),''))
    returning * into r;
    insert into public.warehouses (company_id, branch_id, name, is_main) values (v_c, r.id, left('Bodega ' || v_name, 60), true);
    perform public._audit(v_c, 'sucursal', r.id, 'Creó la sucursal ' || r.name, jsonb_build_object('direccion', r.address));
  else
    select * into old from public.branches where id = v_id and company_id = v_c;
    if old.id is null then raise exception 'Sucursal no encontrada'; end if;
    if old.is_main and not coalesce((p->>'active')::boolean, true) then raise exception 'La sucursal principal no se puede desactivar'; end if;
    if old.active and not coalesce((p->>'active')::boolean, true) then
      if exists (select 1 from public.profiles where branch_id = v_id and active) then raise exception 'Hay usuarios asignados a esta sucursal: cámbialos de sucursal antes de desactivarla'; end if;
      if exists (select 1 from public.shifts where branch_id = v_id and status = 'abierto') then raise exception 'Hay turnos abiertos en esta sucursal'; end if;
      if exists (select 1 from public.product_stock s join public.warehouses w on w.id = s.warehouse_id where w.branch_id = v_id and s.qty <> 0) then
        raise exception 'Sus bodegas todavía tienen existencia: trasládala antes de desactivarla'; end if;
    end if;
    update public.branches set name = v_name, address = nullif(trim(coalesce(p->>'address', old.address)),''), comuna = nullif(trim(coalesce(p->>'comuna', old.comuna)),''),
      city = nullif(trim(coalesce(p->>'city', old.city)),''), phone = nullif(trim(coalesce(p->>'phone', old.phone)),''), sii_code = nullif(trim(coalesce(p->>'sii_code', old.sii_code)),''),
      active = coalesce((p->>'active')::boolean, old.active)
    where id = v_id returning * into r;
    perform public._audit(v_c, 'sucursal', r.id, 'Cambió la sucursal ' || r.name,
      public._diff(jsonb_build_object('nombre', old.name, 'direccion', old.address, 'comuna', old.comuna, 'ciudad', old.city, 'telefono', old.phone, 'codigo_sii', old.sii_code, 'activo', old.active),
                   jsonb_build_object('nombre', r.name, 'direccion', r.address, 'comuna', r.comuna, 'ciudad', r.city, 'telefono', r.phone, 'codigo_sii', r.sii_code, 'activo', r.active)));
  end if;
  return r.id;
end $$;

create or replace function public.save_warehouse(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); old public.warehouses; r public.warehouses; v_id uuid := nullif(p->>'id','')::uuid;
  v_name text := trim(coalesce(p->>'name', '')); v_branch uuid := nullif(p->>'branch_id','')::uuid;
begin
  if v_c is null or not public.is_admin() or not public.has_menu('config') then raise exception 'No tienes permiso para esta acción'; end if;
  if length(v_name) < 2 or length(v_name) > 60 then raise exception 'El nombre debe tener entre 2 y 60 caracteres'; end if;
  if exists (select 1 from public.warehouses where company_id = v_c and lower(trim(name)) = lower(v_name) and id is distinct from v_id) then raise exception 'Ya existe una bodega con ese nombre'; end if;
  if v_id is null then
    if not exists (select 1 from public.branches where id = v_branch and company_id = v_c and active) then raise exception 'Sucursal no encontrada'; end if;
    insert into public.warehouses (company_id, branch_id, name) values (v_c, v_branch, v_name) returning * into r;
    perform public._audit(v_c, 'bodega', r.id, 'Creó la bodega ' || r.name, null);
  else
    select * into old from public.warehouses where id = v_id and company_id = v_c;
    if old.id is null then raise exception 'Bodega no encontrada'; end if;
    if old.is_main and not coalesce((p->>'active')::boolean, true) then raise exception 'La bodega principal de una sucursal no se puede desactivar'; end if;
    if old.active and not coalesce((p->>'active')::boolean, true) and exists (select 1 from public.product_stock where warehouse_id = v_id and qty <> 0) then
      raise exception 'La bodega todavía tiene existencia: trasládala antes de desactivarla'; end if;
    update public.warehouses set name = v_name, active = coalesce((p->>'active')::boolean, old.active) where id = v_id returning * into r;
    perform public._audit(v_c, 'bodega', r.id, 'Cambió la bodega ' || r.name,
      public._diff(jsonb_build_object('nombre', old.name, 'activo', old.active), jsonb_build_object('nombre', r.name, 'activo', r.active)));
  end if;
  return r.id;
end $$;

-- asignar la sucursal de un usuario
create or replace function public.set_user_branch(p_user uuid, p_branch uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); u public.profiles; b public.branches;
begin
  if v_c is null or not public.is_admin() or not public.has_menu('usuarios') then raise exception 'No tienes permiso para esta acción'; end if;
  select * into u from public.profiles where id = p_user and company_id = v_c;
  select * into b from public.branches where id = p_branch and company_id = v_c and active;
  if u.id is null then raise exception 'Usuario no encontrado'; end if;
  if b.id is null then raise exception 'Sucursal no encontrada'; end if;
  if exists (select 1 from public.shifts where user_id = u.id and status = 'abierto') then raise exception '% tiene un turno abierto: ciérralo antes de cambiarlo de sucursal', u.name; end if;
  if u.branch_id is distinct from b.id then
    update public.profiles set branch_id = b.id where id = u.id;
    perform public._audit(v_c, 'usuario', u.id, 'Cambió la sucursal de ' || u.name,
      jsonb_build_object('sucursal', jsonb_build_object('antes', (select name from public.branches where id = u.branch_id), 'despues', b.name)));
  end if;
end $$;

-- dónde trabaja el usuario (para la pantalla de venta)
create or replace function public.my_location() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('branch_id', b.id, 'branch', b.name, 'warehouse_id', w.id, 'warehouse', w.name,
    'branches', (select count(*) from public.branches where company_id = b.company_id and active))
  from public.warehouses w join public.branches b on b.id = w.branch_id
  where w.id = public._user_wh(public.my_company())
$$;

revoke all on function public._seed_locations(uuid), public._companies_seed_locations(), public._main_wh(uuid), public._user_wh(uuid), public._default_wh(uuid),
  public._stock_moves_wh(), public._stock_moves_apply(), public._fill_location(), public._fill_branch(), public._profiles_branch(),
  public._products_stock_ins(), public._products_stock_init() from public, anon, authenticated;
revoke all on function public.adjust_stock(uuid, text, numeric, text, uuid), public.transfer_stock(uuid, uuid, uuid, numeric, text),
  public.save_branch(jsonb), public.save_warehouse(jsonb), public.set_user_branch(uuid, uuid), public.my_location() from public, anon;
grant execute on function public.adjust_stock(uuid, text, numeric, text, uuid), public.transfer_stock(uuid, uuid, uuid, numeric, text),
  public.save_branch(jsonb), public.save_warehouse(jsonb), public.set_user_branch(uuid, uuid), public.my_location() to authenticated;
