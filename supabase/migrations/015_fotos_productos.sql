-- 015 · Foto opcional de cada producto (Supabase Storage).
-- Ruta: productos/<id del comercio>/<id del producto>-<marca de tiempo>.webp|png|jpg
-- Lectura pública (se muestra en la venta); escritura del administrador con Inventario habilitado, solo en su carpeta.

alter table public.products add column if not exists image_path text;
grant select (image_path) on public.products to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('productos', 'productos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

create or replace function public._can_product_img(p_folder text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_super() or (public.is_admin() and public.my_company()::text = p_folder and public.has_menu('inventario'))
$$;
revoke all on function public._can_product_img(text) from public, anon;
grant execute on function public._can_product_img(text) to authenticated;

drop policy if exists productos_select on storage.objects;
drop policy if exists productos_insert on storage.objects;
drop policy if exists productos_update on storage.objects;
drop policy if exists productos_delete on storage.objects;
create policy productos_select on storage.objects for select to authenticated
  using (bucket_id = 'productos' and public._can_product_img((storage.foldername(name))[1]));
create policy productos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'productos' and public._can_product_img((storage.foldername(name))[1]));
create policy productos_update on storage.objects for update to authenticated
  using (bucket_id = 'productos' and public._can_product_img((storage.foldername(name))[1]))
  with check (bucket_id = 'productos' and public._can_product_img((storage.foldername(name))[1]));
create policy productos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'productos' and public._can_product_img((storage.foldername(name))[1]));

-- asigna (o quita con p_path nulo) la foto; devuelve la anterior para borrarla
create or replace function public.set_product_image(p_product uuid, p_path text) returns text
language plpgsql security definer set search_path = '' as $$
declare pr public.products; v_old text;
begin
  select * into pr from public.products where id = p_product;
  if pr.id is null or not public._can_product_img(pr.company_id::text) then raise exception 'No tienes permiso para esta acción'; end if;
  if p_path is not null then
    if p_path !~ ('^' || pr.company_id::text || '/' || pr.id::text || '-[0-9]+\.(png|jpg|webp)$') then raise exception 'Archivo de foto no válido'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'productos' and o.name = p_path) then
      raise exception 'La foto no se subió correctamente; inténtalo de nuevo'; end if;
  end if;
  v_old := pr.image_path;
  update public.products set image_path = p_path where id = p_product;
  return v_old;
end $$;
revoke all on function public.set_product_image(uuid, text) from public, anon;
grant execute on function public.set_product_image(uuid, text) to authenticated;
