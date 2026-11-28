-- 010 · Menú por usuario. profiles.menus = null → usa el menú del comercio; si no, lista de secciones permitidas.
-- Lo efectivo es lo que permiten a la vez el comercio y el usuario. "Mi cuenta" siempre está.
alter table public.profiles add column if not exists menus jsonb;

create or replace function public.set_user_menus(p_user uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.profiles; ok text[]; l text[];
begin
  if not public._can_manage(p_user) then raise exception 'No tienes permiso para esta acción'; end if;
  select * into v from public.profiles where id = p_user;
  if p is null then update public.profiles set menus = null where id = p_user; perform public._log(v.company_id, 'Restableció el menú de ' || v.username); return; end if;
  ok := case v.role when 'admin' then array['inicio','vender','ventas','caja','inventario','compras','gastos','clientes','reportes','usuarios','config']
                    else array['vender','ventas','caja','inventario','clientes'] end;
  select coalesce(array_agg(distinct x), '{}') into l from jsonb_array_elements_text(p) x where x = any(ok);
  if cardinality(l) = 0 then raise exception 'Deja al menos una sección habilitada (o desactiva al usuario)'; end if;
  update public.profiles set menus = to_jsonb(l) where id = p_user;
  perform public._log(v.company_id, 'Cambió el menú de ' || v.username);
end $$;
revoke all on function public.set_user_menus(uuid, jsonb) from public, anon;
grant execute on function public.set_user_menus(uuid, jsonb) to authenticated;

-- al cambiar de rol, el menú personal se restablece (las secciones son distintas por rol)
create or replace function public.update_user(p_user uuid, p_name text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.profiles;
begin
  if not public._can_manage(p_user) then raise exception 'No tienes permiso para esta acción'; end if;
  select * into v from public.profiles where id = p_user;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Escribe el nombre de la persona'; end if;
  if p_role not in ('admin', 'empleado') then raise exception 'Rol no válido'; end if;
  if p_role <> v.role and not public.is_super() then raise exception 'Solo el super administrador puede cambiar el rol'; end if;
  update public.profiles set name = trim(p_name), role = p_role, menus = case when p_role <> v.role then null else menus end where id = p_user;
  perform public._log(v.company_id, 'Editó el usuario ' || v.username ||
    case when p_role <> v.role then ' (ahora ' || case p_role when 'admin' then 'administrador' else 'vendedor' end || ')' else '' end);
end $$;

create or replace function public.whoami() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'username', p.username, 'role', p.role,
    'must_change_password', p.must_change_password, 'menus', p.menus, 'company', to_jsonb(c))
  from public.profiles p left join public.companies c on c.id = p.company_id
  where p.id = auth.uid() and p.active and (p.role = 'super' or c.status = 'activo')
$$;
