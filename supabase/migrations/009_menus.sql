-- 009 · Menú habilitado por comercio y por rol (lo decide el super admin).
-- menus = null  → todo habilitado.  menus = {"admin": [...], "empleado": [...]} → solo esas secciones.
-- "Mi cuenta" siempre está disponible.

alter table public.companies add column if not exists menus jsonb;

create or replace function public.set_company_menus(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin text[] := array['inicio','vender','ventas','caja','inventario','compras','gastos','clientes','reportes','usuarios','config'];
  v_emp text[] := array['vender','ventas','caja','inventario','clientes'];
  a text[]; e text[];
begin
  if not public.is_super() then raise exception 'No tienes permiso para esta acción'; end if;
  if not exists (select 1 from public.companies where id = p_id) then raise exception 'Comercio no encontrado'; end if;
  if p is null then update public.companies set menus = null where id = p_id; perform public._log(p_id, 'Habilitó todo el menú'); return; end if;
  select coalesce(array_agg(distinct x), '{}') into a from jsonb_array_elements_text(coalesce(p->'admin', '[]')) x where x = any(v_admin);
  select coalesce(array_agg(distinct x), '{}') into e from jsonb_array_elements_text(coalesce(p->'empleado', '[]')) x where x = any(v_emp);
  if cardinality(a) = 0 then raise exception 'El administrador debe tener al menos una sección habilitada'; end if;
  if cardinality(e) = 0 then raise exception 'El vendedor debe tener al menos una sección habilitada'; end if;
  update public.companies set menus = jsonb_build_object('admin', to_jsonb(a), 'empleado', to_jsonb(e)) where id = p_id;
  perform public._log(p_id, 'Cambió el menú habilitado del comercio');
end $$;
revoke all on function public.set_company_menus(uuid, jsonb) from public, anon;
grant execute on function public.set_company_menus(uuid, jsonb) to authenticated;
