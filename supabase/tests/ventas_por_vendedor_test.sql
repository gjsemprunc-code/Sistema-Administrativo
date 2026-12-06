-- Prueba: cada vendedor lee solo sus ventas (y, con Clientes, las ventas asignadas a un cliente). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); v1 uuid := gen_random_uuid(); v2 uuid := gen_random_uuid(); p1 uuid; k uuid; r text := ''; n int; m int;
  procedure_as text;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'Bodega Prueba','BP',100);
  insert into auth.users(id,email) values (ua,'vv1@t.l'),(v1,'vv2@t.l'),(v2,'vv3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.vv.a'),(v1,c,'empleado','Vendedor Uno','t.vv.1'),(v2,c,'empleado','Vendedor Dos','t.vv.2');
  insert into public.products(company_id,code,name,prices,taxable,stock) values (c,'1','Arroz','{"detal":200}',false,50) returning id into p1;
  insert into public.customers(company_id,name) values (c,'Cliente Fiel') returning id into k;

  -- vendedor 1: una venta sin cliente
  perform set_config('request.jwt.claims', json_build_object('sub',v1,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','pos','amount_native',200))));
  execute 'reset role';
  -- vendedor 2: una venta sin cliente y otra a un cliente
  perform set_config('request.jwt.claims', json_build_object('sub',v2,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','pos','amount_native',400))));
  perform public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',3)),'payments',jsonb_build_array(jsonb_build_object('method','pos','amount_native',600))));
  execute 'reset role';

  -- vendedor 1 con su menú normal (incluye Ventas, Caja y Clientes)
  perform set_config('request.jwt.claims', json_build_object('sub',v1,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  select count(*), count(*) filter (where user_id <> v1) into n, m from public.sales; r := r||' | vendedor 1 ve '||n||' ventas, de otros: '||m||' (solo la del cliente)';
  select count(*) into n from public.payments; r := r||', pagos '||n;
  select count(*) into n from public.sale_items; r := r||', ítems '||n;
  select count(*) into n from public.sales where customer_id is null and user_id <> v1; r := r||' | ventas sin cliente de otro vendedor: '||n;
  execute 'reset role';
  -- vendedor 1 sin Clientes
  update public.profiles set menus = '["vender","ventas","caja"]' where id = v1;
  perform set_config('request.jwt.claims', json_build_object('sub',v1,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.sales; r := r||' | sin Clientes ve '||n||' venta (la suya)';
  select count(*) into n from public.payments; r := r||', pagos '||n;
  execute 'reset role';
  -- vendedor 2 ve sus dos ventas
  perform set_config('request.jwt.claims', json_build_object('sub',v2,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.sales; r := r||' | vendedor 2 ve '||n||' ventas';
  execute 'reset role';
  -- el administrador ve todo
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.sales; select count(*) into m from public.payments; r := r||' | administrador ve '||n||' ventas y '||m||' pagos';
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
