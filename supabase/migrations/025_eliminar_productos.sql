-- Eliminar productos (uno o varios) desde Inventario.
-- Solo el administrador con el menú Inventario. Un producto que ya tiene historia
-- (ventas, compras o devoluciones) no se puede borrar sin romper esos documentos:
-- ese se desactiva. Los demás se borran junto con sus movimientos de existencia.
-- Devuelve cuántos se borraron, cuántos se desactivaron y las fotos a quitar del almacenamiento.
create or replace function public.delete_products(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_co uuid := public.my_company(); v_del uuid[]; v_keep uuid[]; v_imgs text[];
begin
  if v_co is null or not public.is_admin() or not public.has_menu('inventario') then
    raise exception 'No tienes permiso para esta acción';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then return jsonb_build_object('deleted',0,'deactivated',0,'images','[]'::jsonb); end if;
  if cardinality(p_ids) > 1000 then raise exception 'Elimina como máximo 1000 productos a la vez'; end if;

  select coalesce(array_agg(p.id) filter (where not h.used), '{}'), coalesce(array_agg(p.id) filter (where h.used), '{}'),
         coalesce(array_agg(p.image_path) filter (where not h.used and p.image_path is not null), '{}')
    into v_del, v_keep, v_imgs
  from public.products p
  cross join lateral (select exists (select 1 from public.sale_items x where x.product_id = p.id)
                          or exists (select 1 from public.purchase_items x where x.product_id = p.id)
                          or exists (select 1 from public.credit_note_items x where x.product_id = p.id) as used) h
  where p.id = any(p_ids) and p.company_id = v_co;

  delete from public.stock_moves where product_id = any(v_del);
  delete from public.products where id = any(v_del);
  update public.products set active = false where id = any(v_keep) and active;

  if cardinality(v_del) + cardinality(v_keep) > 0 then
    insert into public.audit_log(company_id, action)
    values (v_co, format('Eliminó %s producto(s) del inventario%s', cardinality(v_del),
      case when cardinality(v_keep) > 0 then format(' y desactivó %s con ventas o compras', cardinality(v_keep)) else '' end));
  end if;
  return jsonb_build_object('deleted', cardinality(v_del), 'deactivated', cardinality(v_keep), 'images', to_jsonb(v_imgs));
end $$;
revoke all on function public.delete_products(uuid[]) from public, anon;
grant execute on function public.delete_products(uuid[]) to authenticated, service_role;
