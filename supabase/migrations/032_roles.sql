-- 032 · Roles supervisor, inventario y compras (Fase 1, paso 6)
-- Hasta ahora el servidor decidía con "es administrador". Ahora decide por rol:
--   supervisor : vende; ve todas las ventas, turnos y pagos; fuerza cierres; verifica pagos; devuelve sin clave ajena;
--                autoriza con su clave devoluciones y ventas a crédito sobre el límite; gastos; reportes sin costos.
--   inventario : productos (sin cambiar precios de venta), costos, ajustes, traslados, importación.
--   compras    : productos (sin cambiar precios de venta), costos, proveedores, compras.
-- Usuarios, configuración, sucursales, métodos de pago, tasa y precios siguen siendo solo del administrador.
-- El administrador del comercio crea y cambia de rol a los usuarios que no son administradores.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('super','admin','supervisor','inventario','compras','empleado'));

-- secciones que puede tener cada rol (el comercio y el usuario pueden restringir más)
create or replace function public._role_menus(p_role text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_role
    when 'admin' then array['inicio','vender','ventas','caja','inventario','compras','gastos','clientes','reportes','usuarios','config']
    when 'supervisor' then array['inicio','vender','ventas','caja','inventario','gastos','clientes','reportes']
    when 'inventario' then array['inventario']
    when 'compras' then array['inventario','compras']
    when 'empleado' then array['vender','ventas','caja','inventario','clientes']
    else array[]::text[] end
$$;

create or replace function public.has_role(p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.my_company() is not null and coalesce(public.my_role() = any(p_roles), false)
$$;
revoke all on function public.has_role(text[]) from public, anon;
grant execute on function public.has_role(text[]) to authenticated;

create or replace function public.has_menu(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (p.role = 'super' and public.is_super()) or (p.role <> 'super' and public._aal_ok()
      and p_id = any(public._role_menus(p.role))
      and (c.menus is null or c.menus -> p.role is null or (c.menus -> p.role) ? p_id)
      and (p.menus is null or p.menus ? p_id))
    from public.profiles p left join public.companies c on c.id = p.company_id
    where p.id = auth.uid() and p.active), false)
$$;

-- usuario y clave de un administrador o supervisor activo del comercio (para autorizar)
create or replace function public._authorizer(p_company uuid, p_user text, p_pass text) returns uuid
language sql stable security definer set search_path = '' as $$
  select pr.id from public.profiles pr join auth.users u on u.id = pr.id
  where pr.username = lower(trim(coalesce(p_user, ''))) and pr.role in ('admin', 'supervisor') and pr.active and pr.company_id = p_company
    and case when u.encrypted_password like '$2%' then u.encrypted_password = extensions.crypt(coalesce(p_pass, ''), u.encrypted_password) else false end
$$;
revoke all on function public._authorizer(uuid, text, text) from public, anon, authenticated;

-- precios de venta: solo el administrador los cambia (inventario y compras sí ponen el precio al crear un producto)
create or replace function public._products_prices_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and new.prices is distinct from old.prices and not public.has_role(array['admin']) then
    raise exception 'Solo el administrador puede cambiar los precios de venta'; end if;
  return new;
end $$;
drop trigger if exists products_prices_guard on public.products;
create trigger products_prices_guard before update of prices on public.products for each row execute function public._products_prices_guard();

-- funciones: "es administrador" pasa a "tiene uno de estos roles"
do $mig$
declare d text; x record;
  A constant text := 'public.has_role(array[''admin'',''supervisor''])';
  I constant text := 'public.has_role(array[''admin'',''inventario''])';
  IC constant text := 'public.has_role(array[''admin'',''inventario'',''compras''])';
  C constant text := 'public.has_role(array[''admin'',''compras''])';
begin
  for x in select * from (values
    ('public._can_product_img(text)', IC, 1), ('public.adjust_stock(uuid,text,numeric,text,uuid)', I, 1), ('public.transfer_stock(uuid,uuid,uuid,numeric,text)', I, 1),
    ('public.fiscal_retry(uuid)', A, 1), ('public.fiscal_send(uuid)', A, 1), ('public.force_close_shift(uuid,jsonb)', A, 1), ('public.shift_expected(uuid)', A, 1),
    ('public.verify_payment(uuid)', A, 1), ('public.mark_purchase_paid(uuid)', C, 1), ('public.register_purchase(jsonb)', C, 1), ('public.product_costs()', IC, 1),
    ('public.register_expense(jsonb)', A, 4), ('public.register_sale(jsonb)', A, 3), ('public.report_now()', A, 1),
    ('public.report_range(timestamptz,timestamptz)', A, 1), ('public.create_credit_note(jsonb)', A, 1)
  ) v(sig, rep, n) loop
    d := pg_get_functiondef(x.sig::regprocedure);
    if (select count(*) from regexp_matches(d, 'public\.is_admin\(\)', 'g')) <> x.n then raise exception '%: se esperaban % usos de is_admin', x.sig, x.n; end if;
    d := replace(d, 'public.is_admin()', x.rep);
    d := replace(d, 'public.my_role() not in (''admin'',''empleado'')', 'public.my_role() not in (''admin'',''supervisor'',''empleado'')');
    execute d;
  end loop;

  -- abrir turno y registrar abonos: también el supervisor
  for x in select * from (values ('public.open_shift(numeric,numeric)'), ('public.register_receipt(uuid,text,numeric)')) v(sig) loop
    d := pg_get_functiondef(x.sig::regprocedure);
    if d !~ 'public\.my_role\(\) not in \(''admin'',''empleado''\)' then raise exception '%: no se pudo adaptar', x.sig; end if;
    execute replace(d, 'public.my_role() not in (''admin'',''empleado'')', 'public.my_role() not in (''admin'',''supervisor'',''empleado'')');
  end loop;

  -- devolución: también autoriza un supervisor
  d := pg_get_functiondef('public.create_credit_note(jsonb)'::regprocedure);
  if d !~ 'and pr.role = ''admin'' and pr.active' then raise exception 'create_credit_note: no se pudo adaptar'; end if;
  d := replace(d, 'and pr.role = ''admin'' and pr.active', 'and pr.role in (''admin'',''supervisor'') and pr.active');
  if d !~ 'and u.encrypted_password = extensions.crypt\(coalesce\(p->>''auth_password'',''''\), u.encrypted_password\);' then raise exception 'create_credit_note: clave'; end if;
  d := replace(d, 'and u.encrypted_password = extensions.crypt(coalesce(p->>''auth_password'',''''), u.encrypted_password);',
    'and case when u.encrypted_password like ''$2%'' then u.encrypted_password = extensions.crypt(coalesce(p->>''auth_password'',''''), u.encrypted_password) else false end;');
  d := replace(d, 'Usuario o contraseña de administrador incorrectos', 'Usuario o contraseña de administrador o supervisor incorrectos');
  execute d;

  -- venta a crédito sobre el límite: el administrador o supervisor que vende, o la autorización con su usuario y clave
  d := pg_get_functiondef('public.register_sale(jsonb)'::regprocedure);
  if d !~ 'if v_credit > 0 and v_cust.credit_limit > 0 and public._customer_balance\(v_cust.id\) \+ v_credit > v_cust.credit_limit then' then raise exception 'register_sale: no se pudo adaptar el límite'; end if;
  d := replace(d, 'if v_credit > 0 and v_cust.credit_limit > 0 and public._customer_balance(v_cust.id) + v_credit > v_cust.credit_limit then',
    'if v_credit > 0 and v_cust.credit_limit > 0 and public._customer_balance(v_cust.id) + v_credit > v_cust.credit_limit
     and (public.has_role(array[''admin'',''supervisor'']) or public._authorizer(v_c, p->>''auth_username'', p->>''auth_password'') is not null) then
    perform public._log(v_c, ''Venta a crédito sobre el límite de '' || v_cust.name || '' autorizada por ''
      || coalesce((select username from public.profiles where id = public._authorizer(v_c, p->>''auth_username'', p->>''auth_password'')), (select username from public.profiles where id = auth.uid())));
  end if;
  if v_credit > 0 and v_cust.credit_limit > 0 and public._customer_balance(v_cust.id) + v_credit > v_cust.credit_limit
     and not public.has_role(array[''admin'',''supervisor''])
     and public._authorizer(v_c, p->>''auth_username'', p->>''auth_password'') is null then
    if nullif(p->>''auth_username'', '''') is not null then
      perform public._log(v_c, ''Intento fallido de autorizar crédito sobre el límite de '' || v_cust.name);
      raise exception ''Usuario o contraseña de administrador o supervisor incorrectos''; end if;');
  execute d;

  -- reportes: costos y utilidad solo para el administrador
  d := pg_get_functiondef('public.report_range(timestamptz,timestamptz)'::regprocedure);
  if (select count(*) from regexp_matches(d, '''cost'', i\.cost', 'g')) <> 2 then raise exception 'report_range: costos'; end if;
  d := replace(d, '''cost'', i.cost', '''cost'', case when public.has_role(array[''admin'']) then i.cost else 0 end');
  execute d;
  d := pg_get_functiondef('public.report_now()'::regprocedure);
  if (select count(*) from regexp_matches(d, '''cost'', p\.cost', 'g')) <> 1 then raise exception 'report_now: costos'; end if;
  d := replace(d, '''cost'', p.cost', '''cost'', case when public.has_role(array[''admin'']) then p.cost else 0 end');
  execute d;
end $mig$;

-- lectura de tablas
do $mig$
declare x record; q text; w text;
begin
  for x in select * from (values
    ('sales','sales_read','admin,supervisor'), ('sale_items','sale_items_read','admin,supervisor'), ('payments','payments_read','admin,supervisor'),
    ('credit_notes','credit_notes_read','admin,supervisor'), ('credit_note_items','credit_note_items_read','admin,supervisor'),
    ('fiscal_documents','fiscal_documents_read','admin,supervisor'), ('shifts','shifts_read','admin,supervisor'), ('expenses','expenses_read','admin,supervisor'),
    ('profiles','profiles_read','admin,supervisor'), ('customers','customers_admin_upd','admin,supervisor'), ('customers','customers_ins','admin,supervisor'),
    ('products','products_admin_ins','admin,inventario,compras'), ('products','products_admin_upd','admin,inventario,compras'),
    ('stock_moves','stock_moves_read','admin,inventario,compras'),
    ('purchases','purchases_read','admin,compras'), ('purchase_items','purchase_items_read','admin,compras'),
    ('suppliers','suppliers_admin_ins','admin,compras'), ('suppliers','suppliers_admin_upd','admin,compras')
  ) v(t, pol, roles) loop
    select qual, with_check into q, w from pg_policies where schemaname = 'public' and tablename = x.t and policyname = x.pol;
    if coalesce(q, '') !~ 'is_admin\(\)' and coalesce(w, '') !~ 'is_admin\(\)' then raise exception 'Regla %.% sin is_admin', x.t, x.pol; end if;
    q := replace(q, 'is_admin()', format('has_role(%L::text[])', '{' || x.roles || '}'));
    w := replace(w, 'is_admin()', format('has_role(%L::text[])', '{' || x.roles || '}'));
    execute format('alter policy %I on public.%I', x.pol, x.t) || coalesce(' using (' || q || ')', '') || coalesce(' with check (' || w || ')', '');
  end loop;
end $mig$;

-- usuarios: el administrador del comercio gestiona a los que no son administradores
create or replace function public._can_manage(p_target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles t where t.id = p_target and t.role <> 'super' and t.id <> auth.uid()
    and (public.is_super() or (public.is_admin() and public.has_menu('usuarios') and t.role <> 'admin' and t.company_id = public.my_company())))
$$;

create or replace function public._role_name(p_role text) returns text
language sql immutable set search_path = '' as $$
  select case p_role when 'admin' then 'administrador' when 'supervisor' then 'supervisor' when 'inventario' then 'inventario'
    when 'compras' then 'compras' when 'empleado' then 'vendedor' else p_role end
$$;

create or replace function public.create_user(p_company uuid, p_name text, p_username text, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_pass text;
begin
  /*menu*/ if not public.has_any(array['usuarios']) then raise exception 'No tienes permiso para esta acción'; end if;
  if p_role not in ('admin','supervisor','inventario','compras','empleado') then raise exception 'Rol inválido'; end if;
  if not (public.is_super() or (public.is_admin() and p_role <> 'admin' and p_company = public.my_company())) then
    raise exception 'No tienes permiso para esta acción'; end if;
  if not exists (select 1 from public.companies where id = p_company) then raise exception 'Comercio no encontrado'; end if;
  v_pass := public._create_auth_user(p_company, p_role, p_name, p_username);
  perform public._log(p_company, 'Creó el usuario ' || lower(trim(p_username)) || ' (' || public._role_name(p_role) || ')');
  return jsonb_build_object('username', lower(trim(p_username)), 'password', v_pass);
end $$;

create or replace function public.update_user(p_user uuid, p_name text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.profiles;
begin
  if not public._can_manage(p_user) then raise exception 'No tienes permiso para esta acción'; end if;
  select * into v from public.profiles where id = p_user;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Escribe el nombre de la persona'; end if;
  if p_role not in ('admin','supervisor','inventario','compras','empleado') then raise exception 'Rol no válido'; end if;
  if p_role <> v.role and p_role = 'admin' and not public.is_super() then raise exception 'Solo el super administrador puede nombrar administradores'; end if;
  if p_role <> v.role and exists (select 1 from public.shifts where user_id = v.id and status = 'abierto') then
    raise exception '% tiene un turno abierto: ciérralo antes de cambiarle el rol', v.name; end if;
  update public.profiles set name = trim(p_name), role = p_role, menus = case when p_role <> v.role then null else menus end where id = p_user;
  perform public._log(v.company_id, 'Editó el usuario ' || v.username ||
    case when p_role <> v.role then ' (ahora ' || public._role_name(p_role) || ')' else '' end);
end $$;

create or replace function public.set_user_menus(p_user uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.profiles; l text[];
begin
  if not public._can_manage(p_user) then raise exception 'No tienes permiso para esta acción'; end if;
  select * into v from public.profiles where id = p_user;
  if p is null then update public.profiles set menus = null where id = p_user; perform public._log(v.company_id, 'Restableció el menú de ' || v.username); return; end if;
  select coalesce(array_agg(distinct x), '{}') into l from jsonb_array_elements_text(p) x where x = any(public._role_menus(v.role));
  if cardinality(l) = 0 then raise exception 'Deja al menos una sección habilitada (o desactiva al usuario)'; end if;
  update public.profiles set menus = to_jsonb(l) where id = p_user;
  perform public._log(v.company_id, 'Cambió el menú de ' || v.username);
end $$;

-- menú por rol del comercio (súper administrador): las claves que no vengan quedan con todo lo del rol
create or replace function public.set_company_menus(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r text; l text[]; m jsonb := '{}';
begin
  if not public.is_super() then raise exception 'No tienes permiso para esta acción'; end if;
  if not exists (select 1 from public.companies where id = p_id) then raise exception 'Comercio no encontrado'; end if;
  if p is null then update public.companies set menus = null where id = p_id; perform public._log(p_id, 'Habilitó todo el menú'); return; end if;
  foreach r in array array['admin','supervisor','inventario','compras','empleado'] loop
    if p ? r then
      select coalesce(array_agg(distinct x), '{}') into l from jsonb_array_elements_text(coalesce(p->r, '[]')) x where x = any(public._role_menus(r));
      if cardinality(l) = 0 then raise exception 'El rol % debe tener al menos una sección habilitada', public._role_name(r); end if;
      m := m || jsonb_build_object(r, to_jsonb(l));
    end if;
  end loop;
  if not m ? 'admin' or not m ? 'empleado' then raise exception 'Faltan las secciones del administrador o del vendedor'; end if;
  update public.companies set menus = m where id = p_id;
  perform public._log(p_id, 'Cambió el menú habilitado del comercio');
end $$;

revoke all on function public._role_menus(text), public._role_name(text), public._products_prices_guard() from public, anon, authenticated;

-- el costo de cada ítem vendido o devuelto no se lee directo (los reportes lo entregan solo al administrador)
revoke select on public.sale_items, public.credit_note_items from authenticated;
grant select (id, company_id, sale_id, product_id, name, qty, price, list_price, discount_pct, tax_rate) on public.sale_items to authenticated;
grant select (id, company_id, credit_note_id, product_id, name, qty, price, tax_rate) on public.credit_note_items to authenticated;
do $$ begin
  if exists (select 1 from information_schema.column_privileges where table_schema = 'public' and grantee = 'authenticated' and privilege_type = 'SELECT'
             and table_name in ('sale_items','credit_note_items') and column_name = 'cost') then raise exception 'El costo de los ítems sigue legible'; end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'sale_items') <> 11
     or (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'credit_note_items') <> 9 then
    raise exception 'sale_items o credit_note_items cambiaron de columnas: revisar los permisos'; end if;
end $$;
