-- 027 · Auditoría estructurada (Fase 1, paso 2)
-- 1) audit_log guarda qué registro cambió (entity, entity_id), el valor anterior y el nuevo de cada campo (changes) y el motivo.
-- 2) Triggers registran solos los cambios de productos (precios, costo, IVA, estado, nombre, código), de la configuración
--    del comercio (impuestos, descuento máximo, datos fiscales, menús, listas de precios), de usuarios (rol, estado, menús)
--    y de condiciones de clientes (límite de crédito, lista de precios). No dependen de la pantalla: también quedan los
--    cambios hechos por importación, ajuste masivo o cualquier otra vía.
-- 3) El motivo opcional llega en el encabezado HTTP x-motivo (texto UTF-8 en base64); si falta o es inválido, queda vacío.
-- 4) log_export() registra exportaciones e impresiones de datos del comercio.
-- La tasa de cambio no se incluye: set_rate y la actualización automática del BCV ya la registran.

alter table public.audit_log
  add column if not exists entity text check (entity is null or length(entity) <= 40),
  add column if not exists entity_id uuid,
  add column if not exists changes jsonb,
  add column if not exists reason text check (reason is null or length(reason) <= 300);
create index if not exists audit_log_entity_idx on public.audit_log (company_id, entity, entity_id, created_at desc);

-- motivo enviado por la aplicación (no falla nunca: un encabezado mal formado no debe impedir guardar)
create or replace function public._reason() returns text
language plpgsql stable set search_path = '' as $$
declare h text;
begin
  h := nullif(current_setting('request.headers', true), '')::json ->> 'x-motivo';
  if h is null then return null; end if;
  return nullif(left(trim(convert_from(decode(h, 'base64'), 'UTF8')), 300), '');
exception when others then return null;
end $$;

-- diferencias campo a campo entre dos objetos: {"campo": {"antes": x, "despues": y}}
create or replace function public._diff(a jsonb, b jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('antes', a -> k, 'despues', b -> k)), '{}'::jsonb)
  from (select jsonb_object_keys(coalesce(a, '{}') || coalesce(b, '{}')) k) x
  where (a -> k) is distinct from (b -> k)
$$;

-- nombre legible de un campo para el texto de la acción
create or replace function public._label(k text) returns text
language sql immutable set search_path = '' as $$
  select case k when 'descuento_maximo' then 'descuento máximo' when 'limite_credito' then 'límite de crédito'
    when 'razon_social' then 'razón social' when 'emision_fiscal' then 'emisión fiscal' when 'pais' then 'país'
    when 'menus' then 'menús' when 'codigo' then 'código' when 'tasa_automatica' then 'tasa automática'
    when 'igtf_tasa' then 'tasa del IGTF' when 'iva' then 'IVA' when 'igtf' then 'IGTF' when 'rif' then 'RIF/RUT'
    else replace(k, '_', ' ') end
$$;

create or replace function public._audit(p_company uuid, p_entity text, p_id uuid, p_action text, p_changes jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (company_id, user_id, action, entity, entity_id, changes, reason)
  values (p_company, auth.uid(), left(p_action, 500), p_entity, p_id, p_changes, public._reason());
$$;

-- ---------- productos ----------
create or replace function public._product_snap(p public.products) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('nombre', p.name, 'codigo', p.code, 'costo', p.cost, 'iva', p.taxable, 'activo', p.active)
    || coalesce((select jsonb_object_agg('precio_' || key, value) from jsonb_each(p.prices)), '{}'::jsonb)
$$;

create or replace function public._audit_products() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d jsonb;
begin
  if tg_op = 'INSERT' then
    perform public._audit(new.company_id, 'producto', new.id, 'Creó el producto ' || new.name, public._diff(null, public._product_snap(new)));
  else
    d := public._diff(public._product_snap(old), public._product_snap(new));
    if d <> '{}' then
      perform public._audit(new.company_id, 'producto', new.id,
        'Cambió ' || (select string_agg(public._label(k), ', ' order by k) from jsonb_object_keys(d) k) || ' de ' || new.name, d);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists audit_products on public.products;
create trigger audit_products after insert or update on public.products for each row execute function public._audit_products();

-- ---------- configuración del comercio ----------
create or replace function public._company_snap(c public.companies) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('nombre', c.name, 'rif', c.rif, 'razon_social', c.legal_name, 'giro', c.giro, 'prefijo', c.prefix,
    'iva', c.iva, 'contribuyente', c.taxpayer, 'igtf', c.igtf, 'igtf_tasa', c.igtf_rate, 'descuento_maximo', c.max_discount,
    'pais', c.country, 'emision_fiscal', c.fiscal_provider, 'listas_de_precios', c.price_lists, 'menus', c.menus,
    'plan', c.plan, 'estado', c.status, 'tasa_automatica', c.rate_auto)
$$;

create or replace function public._audit_companies() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d jsonb := public._diff(public._company_snap(old), public._company_snap(new));
begin
  if d <> '{}' then
    perform public._audit(new.id, 'comercio', new.id,
      'Cambió la configuración: ' || (select string_agg(public._label(k), ', ' order by k) from jsonb_object_keys(d) k), d);
  end if;
  return null;
end $$;
drop trigger if exists audit_companies on public.companies;
create trigger audit_companies after update on public.companies for each row execute function public._audit_companies();

-- ---------- usuarios y permisos ----------
create or replace function public._audit_profiles() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d jsonb := public._diff(jsonb_build_object('nombre', old.name, 'usuario', old.username, 'rol', old.role, 'activo', old.active, 'menus', old.menus),
                                jsonb_build_object('nombre', new.name, 'usuario', new.username, 'rol', new.role, 'activo', new.active, 'menus', new.menus));
begin
  if d <> '{}' then
    perform public._audit(coalesce(new.company_id, old.company_id), 'usuario', new.id,
      'Cambió ' || (select string_agg(public._label(k), ', ' order by k) from jsonb_object_keys(d) k) || ' del usuario ' || new.username, d);
  end if;
  return null;
end $$;
drop trigger if exists audit_profiles on public.profiles;
create trigger audit_profiles after update on public.profiles for each row execute function public._audit_profiles();

-- ---------- condiciones de clientes ----------
create or replace function public._audit_customers() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d jsonb := public._diff(jsonb_build_object('limite_credito', old.credit_limit, 'lista_de_precios', old.price_list),
                                jsonb_build_object('limite_credito', new.credit_limit, 'lista_de_precios', new.price_list));
begin
  if d <> '{}' then
    perform public._audit(new.company_id, 'cliente', new.id,
      'Cambió ' || (select string_agg(public._label(k), ', ' order by k) from jsonb_object_keys(d) k) || ' del cliente ' || new.name, d);
  end if;
  return null;
end $$;
drop trigger if exists audit_customers on public.customers;
create trigger audit_customers after update on public.customers for each row execute function public._audit_customers();

-- ---------- exportaciones e impresiones ----------
create or replace function public.log_export(p_what text, p_rows int default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_company() is null then raise exception 'No tienes permiso para esta acción'; end if;
  if length(trim(coalesce(p_what, ''))) < 3 then raise exception 'Indica qué se exportó'; end if;
  perform public._audit(public.my_company(), 'exportacion', null, left('Exportó ' || trim(p_what), 500),
    case when p_rows is null then null else jsonb_build_object('filas', p_rows) end);
end $$;

revoke all on function public._reason(), public._diff(jsonb, jsonb), public._label(text), public._audit(uuid, text, uuid, text, jsonb),
  public._product_snap(public.products), public._company_snap(public.companies),
  public._audit_products(), public._audit_companies(), public._audit_profiles(), public._audit_customers() from public, anon, authenticated;
revoke all on function public.log_export(text, int) from public, anon;
grant execute on function public.log_export(text, int) to authenticated;
