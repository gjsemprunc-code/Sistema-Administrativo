-- 008 · Editar y eliminar usuarios.
-- Editar: nombre (super o administrador sobre sus vendedores) y rol (solo super).
-- Eliminar: solo usuarios sin movimientos; los que ya trabajaron se desactivan para conservar el historial.

create or replace function public.update_user(p_user uuid, p_name text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.profiles;
begin
  if not public._can_manage(p_user) then raise exception 'No tienes permiso para esta acción'; end if;
  select * into v from public.profiles where id = p_user;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Escribe el nombre de la persona'; end if;
  if p_role not in ('admin', 'empleado') then raise exception 'Rol no válido'; end if;
  if p_role <> v.role and not public.is_super() then raise exception 'Solo el super administrador puede cambiar el rol'; end if;
  update public.profiles set name = trim(p_name), role = p_role where id = p_user;
  perform public._log(v.company_id, 'Editó el usuario ' || v.username ||
    case when p_role <> v.role then ' (ahora ' || case p_role when 'admin' then 'administrador' else 'vendedor' end || ')' else '' end);
end $$;

create or replace function public.delete_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.profiles;
begin
  if not public._can_manage(p_user) then raise exception 'No tienes permiso para esta acción'; end if;
  select * into v from public.profiles where id = p_user;
  if exists (select 1 from public.shifts where user_id = p_user) or exists (select 1 from public.sales where user_id = p_user)
     or exists (select 1 from public.credit_notes where user_id = p_user) or exists (select 1 from public.receipts where user_id = p_user)
     or exists (select 1 from public.purchases where user_id = p_user) or exists (select 1 from public.expenses where user_id = p_user)
     or exists (select 1 from public.stock_moves where user_id = p_user) then
    raise exception 'Este usuario tiene movimientos registrados y no se puede eliminar. Desactívalo: no podrá entrar y su historial se conserva.';
  end if;
  delete from public.held_sales where user_id = p_user;
  -- el registro de actividad se conserva, con el nombre de usuario en el texto
  update public.audit_log set action = action || ' [' || v.username || ']', user_id = null where user_id = p_user;
  delete from auth.sessions where user_id = p_user;
  delete from auth.users where id = p_user;          -- borra también el perfil y la identidad (en cascada)
  perform public._log(v.company_id, 'Eliminó el usuario ' || v.username);
end $$;

revoke all on function public.update_user(uuid, text, text), public.delete_user(uuid) from public, anon;
grant execute on function public.update_user(uuid, text, text), public.delete_user(uuid) to authenticated;
