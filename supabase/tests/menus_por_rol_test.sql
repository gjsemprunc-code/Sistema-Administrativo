-- Prueba de has_menu por rol. Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uw uuid := gen_random_uuid(); r text := ''; n int;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'Bodega Menus','BM',1);
  insert into auth.users(id,email) values (ua,'m1@t.l'),(uv,'m2@t.l'),(uw,'m3@t.l');
  insert into public.profiles(id,company_id,role,name,username,menus) values (ua,c,'admin','Admin','t.mr.a',null),(uv,c,'empleado','Vende','t.mr.v',null),(uw,c,'empleado','Vende2','t.mr.w','["vender"]');
  insert into public.suppliers(company_id,name) values (c,'Proveedor X');
  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | vendedor: vender='||public.has_menu('vender')||' clientes='||public.has_menu('clientes')||' compras='||public.has_menu('compras')||' reportes='||public.has_menu('reportes')||' config='||public.has_menu('config');
  select count(*) into n from public.suppliers; r := r||' | vendedor ve proveedores: '||n||' (esperado 0)';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',uw,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | vendedor solo con Vender: vender='||public.has_menu('vender')||' inventario='||public.has_menu('inventario');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | admin: compras='||public.has_menu('compras')||' reportes='||public.has_menu('reportes')||' inexistente='||public.has_menu('cualquiera');
  select count(*) into n from public.suppliers; r := r||' | admin ve proveedores: '||n||' (esperado 1)';
  execute 'reset role';
  update public.companies set menus = '{"admin":["vender","ventas"]}' where id = c;
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | admin con menú del comercio limitado: compras='||public.has_menu('compras')||' ventas='||public.has_menu('ventas');
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
