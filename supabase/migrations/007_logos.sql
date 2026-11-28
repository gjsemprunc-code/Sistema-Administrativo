-- 007 · Logo de cada comercio (Supabase Storage).
-- Ruta de cada archivo: logos/<id del comercio>/logo-<marca de tiempo>.<ext>
-- Lectura pública (se muestra en facturas y tickets); escritura solo del super admin
-- o del administrador del propio comercio, y solo dentro de la carpeta de su comercio.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 1048576,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

-- ¿Puede el usuario actual escribir en la carpeta de este comercio?
create or replace function public._can_logo(p_folder text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.companies c where c.id::text = p_folder
    and (public.is_super() or (public.is_admin() and c.id = public.my_company())))
$$;
revoke all on function public._can_logo(text) from public, anon;
grant execute on function public._can_logo(text) to authenticated;

drop policy if exists logos_select on storage.objects;
drop policy if exists logos_insert on storage.objects;
drop policy if exists logos_update on storage.objects;
drop policy if exists logos_delete on storage.objects;
create policy logos_select on storage.objects for select to authenticated
  using (bucket_id = 'logos' and public._can_logo((storage.foldername(name))[1]));
create policy logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and public._can_logo((storage.foldername(name))[1]));
create policy logos_update on storage.objects for update to authenticated
  using (bucket_id = 'logos' and public._can_logo((storage.foldername(name))[1]))
  with check (bucket_id = 'logos' and public._can_logo((storage.foldername(name))[1]));
create policy logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'logos' and public._can_logo((storage.foldername(name))[1]));

-- Fija (o quita, con p_path nulo) el logo del comercio. Devuelve la ruta anterior para borrarla.
create or replace function public.set_company_logo(p_company uuid, p_path text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := coalesce(p_company, public.my_company()); v_old text;
begin
  if v_c is null or not public._can_logo(v_c::text) then raise exception 'No tienes permiso para esta acción'; end if;
  if p_path is not null then
    if p_path !~ ('^' || v_c::text || '/logo-[0-9]+\.(png|jpg|webp)$') then raise exception 'Archivo de logo no válido'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'logos' and o.name = p_path) then
      raise exception 'El logo no se subió correctamente; inténtalo de nuevo'; end if;
  end if;
  select logo_path into v_old from public.companies where id = v_c;
  update public.companies set logo_path = p_path where id = v_c;
  perform public._log(v_c, case when p_path is null then 'Quitó el logo del comercio' else 'Cambió el logo del comercio' end);
  return v_old;
end $$;
revoke all on function public.set_company_logo(uuid, text) from public, anon;
grant execute on function public.set_company_logo(uuid, text) to authenticated;

-- whoami ahora incluye la ruta del logo (es pública).
create or replace function public.whoami() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'username', p.username, 'role', p.role,
    'must_change_password', p.must_change_password, 'company', to_jsonb(c))
  from public.profiles p left join public.companies c on c.id = p.company_id
  where p.id = auth.uid() and p.active and (p.role = 'super' or c.status = 'activo')
$$;
