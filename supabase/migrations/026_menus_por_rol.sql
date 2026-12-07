-- 026 · has_menu respeta las secciones de cada rol también en el servidor.
-- Antes, un usuario sin menú personalizado (menus = null) en un comercio sin menú definido tenía permiso
-- para cualquier sección (por ejemplo, un vendedor podía leer los proveedores, que son del menú Compras).
-- La pantalla ya ocultaba esas secciones; ahora el servidor aplica lo mismo: lo permitido es a la vez
-- lo del rol, lo del comercio y lo del usuario.
create or replace function public.has_menu(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (p.role = 'super' and public.is_super()) or (p.role <> 'super' and public._aal_ok()
      and p_id = any(case p.role when 'admin' then array['inicio','vender','ventas','caja','inventario','compras','gastos','clientes','reportes','usuarios','config']
                                  else array['vender','ventas','caja','inventario','clientes'] end)
      and (c.menus is null or c.menus -> p.role is null or (c.menus -> p.role) ? p_id)
      and (p.menus is null or p.menus ? p_id))
    from public.profiles p left join public.companies c on c.id = p.company_id
    where p.id = auth.uid() and p.active), false)
$$;
