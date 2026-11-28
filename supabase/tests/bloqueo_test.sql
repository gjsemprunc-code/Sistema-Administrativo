-- Prueba del bloqueo en el servidor de Compras y Reportes. Termina con un error intencional para deshacer todo.
do $$
declare ca uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); us uuid := gen_random_uuid(); sp uuid; pr uuid; r text := ''; n int; j jsonb;
begin
  insert into public.companies(id,name,prefix) values (ca,'Comercio A','CA');
  insert into auth.users(id,email) values (ua,'b1@t.l'),(ue,'b2@t.l'),(us,'b3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,ca,'admin','Admin A','t.b.a'),(ue,ca,'empleado','Vend A','t.b.e'),(us,null,'super','Super','t.b.s');
  insert into public.suppliers(company_id,name) values (ca,'Proveedor X') returning id into sp;
  insert into public.products(company_id,code,name,cost,prices) values (ca,'1','Producto',100,'{"detal":200}') returning id into pr;
  insert into public.purchases(company_id,number,supplier_id,total,status,user_id) values (ca,'C-1',sp,1000,'pendiente',ua);

  -- con todo habilitado
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.purchases; r := r||' | habilitado: ve compras '||n;
  j := public.report_range(now() - interval '1 day', now() + interval '1 day'); r := r||', reporte trae compras '||jsonb_array_length(j->'purchases');
  j := public.report_now(); r := r||', productos con costo '||(j->'products'->0->>'cost');
  execute 'reset role';

  -- se bloquean Compras y Reportes al administrador (menú personal)
  update public.profiles set menus = '["inicio","vender","ventas","inventario"]' where id = ua;
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.purchases; r := r||' | bloqueado: ve compras '||n;
  select count(*) into n from public.suppliers; r := r||', proveedores '||n;
  begin insert into public.suppliers(company_id,name) values (ca,'Otro'); r := r||' | CREÓ PROVEEDOR'; exception when others then r := r||' | no crea proveedores: OK'; end;
  begin perform public.register_purchase(jsonb_build_object('supplier_id',sp,'paid',true,'items',jsonb_build_array(jsonb_build_object('product_id',pr,'qty',1,'cost',100)))); r := r||' | REGISTRÓ COMPRA'; exception when others then r := r||' | no registra compras: OK ('||sqlerrm||')'; end;
  begin perform public.mark_purchase_paid((select id from public.purchases where company_id = ca limit 1)); r := r||' | MARCÓ PAGADA'; exception when others then r := r||' | no marca pagadas: OK'; end;
  begin perform public.report_range(now() - interval '1 day', now()); r := r||' | OBTUVO REPORTE'; exception when others then r := r||' | reporte bloqueado: OK'; end;
  begin perform public.report_now(); r := r||' | OBTUVO INVENTARIO VALORIZADO'; exception when others then r := r||' | inventario valorizado bloqueado: OK'; end;
  execute 'reset role';

  -- bloqueo a nivel comercio (y menú personal sin restricción)
  update public.profiles set menus = null where id = ua; update public.companies set menus = '{"admin":["inicio","reportes"],"empleado":["vender"]}' where id = ca;
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.purchases; r := r||' | comercio sin Compras: ve compras '||n;
  j := public.report_range(now() - interval '1 day', now() + interval '1 day'); r := r||', reporte sí, sin compras: '||jsonb_array_length(j->'purchases');
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.report_now(); r := r||' | VENDEDOR VIO REPORTES'; exception when others then r := r||' | vendedor sin reportes: OK'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.purchases where company_id = ca; r := r||' | super ve compras: '||n;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
