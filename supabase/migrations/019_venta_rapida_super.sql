-- 019 · El super admin también puede fijar el modo venta rápida de cada comercio.
create or replace function public.update_company(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super() then raise exception 'No tienes permiso para esta acción'; end if;
  update public.companies set
    name = coalesce(nullif(trim(p->>'name'),''), name), rif = coalesce(nullif(trim(p->>'rif'),''), rif),
    business_type = coalesce(nullif(trim(p->>'business_type'),''), business_type), plan = coalesce(p->>'plan', plan),
    show_receipt = coalesce((p->>'show_receipt')::boolean, show_receipt)
  where id = p_id;
  if not found then raise exception 'Comercio no encontrado'; end if;
  perform public._log(p_id, 'Editó los datos del comercio');
end $$;
