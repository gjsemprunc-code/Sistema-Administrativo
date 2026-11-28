-- Prueba del bloqueo en el servidor de Inicio, Vender, Ventas, Caja, Inventario, Clientes, Usuarios y Configuración.
-- Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); ue2 uuid := gen_random_uuid(); p1 uuid; k uuid; r text := ''; n int; v jsonb;
  procedure_ok boolean;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'Comercio Prueba','CP',250);
  insert into auth.users(id,email) values (ua,'r1@t.l'),(ue,'r2@t.l'),(ue2,'r3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.r.a'),(ue,c,'empleado','Vendedor Uno','t.r.e'),(ue2,c,'empleado','Vendedor Dos','t.r.e2');
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1','Martillo',520,'{"detal":850}',true,25) returning id into p1;
  insert into public.customers(company_id,name) values (c,'Cliente') returning id into k;
  -- el vendedor dos vende con todo habilitado
  perform set_config('request.jwt.claims', json_build_object('sub',ue2,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0); perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',10))));
  execute 'reset role';

  -- ===== vendedor uno con solo "Vender" =====
  update public.profiles set menus = '["vender"]' where id = ue;
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.products; r := r||' | solo Vender: ve productos '||n;
  select count(*) into n from public.customers; r := r||', clientes '||n;
  perform public.open_shift(0,0); v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',10)))); r := r||', abre turno y vende: OK';
  select count(*) into n from public.sales; r := r||', ve ventas: '||n||' (solo la suya)';
  select count(*) into n from public.sale_items; r := r||', ítems: '||n;
  perform public.customer_balance(k); r := r||', saldo al vender: OK';
  insert into public.customers(company_id,name) values (c,'Nuevo'); r := r||', crea cliente: OK';
  select count(*) into n from public.customer_balances(); r := r||' | lista de saldos (Clientes): '||n;
  begin perform public.close_shift('{}'); r := r||' | CERRÓ CAJA SIN CAJA'; exception when others then r := r||' | no cierra caja sin Caja: OK'; end;
  begin perform public.register_receipt(k,'usd',1); r := r||' | REGISTRÓ ABONO'; exception when others then r := r||' | no registra abonos sin Clientes: OK'; end;
  execute 'reset role';

  -- ===== vendedor uno con solo "Caja" =====
  update public.profiles set menus = '["caja"]' where id = ue;
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.products; r := r||' | solo Caja: ve productos '||n;
  begin perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',10)))); r := r||' | VENDIÓ SIN VENDER'; exception when others then r := r||' | no vende sin Vender: OK'; end;
  select count(*) into n from public.shifts; r := r||' | ve su turno: '||n;
  perform public.shift_expected((select id from public.shifts where user_id = ue and status='abierto')); r := r||', calcula su caja: OK';
  execute 'reset role';

  -- ===== administrador con solo "Inicio" =====
  update public.profiles set menus = '["inicio"]' where id = ua;
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.sales; r := r||' | admin solo Inicio: ve ventas '||n;
  select count(*) into n from public.product_costs(); r := r||', costos '||n;
  select count(*) into n from public.stock_moves; r := r||', movimientos '||n;
  begin perform public.adjust_stock(p1,'set',5,'x'); r := r||' | AJUSTÓ INVENTARIO'; exception when others then r := r||' | no ajusta inventario: OK'; end;
  begin insert into public.products(company_id,code,name,prices) values (c,'9','X','{"detal":1}'); r := r||' | CREÓ PRODUCTO'; exception when others then r := r||' | no crea productos: OK'; end;
  begin perform public.update_settings('{"iva":8}'); r := r||' | CAMBIÓ CONFIGURACIÓN'; exception when others then r := r||' | no cambia configuración: OK'; end;
  begin perform public.create_user(c,'Nuevo Vendedor','t.r.nuevo','empleado'); r := r||' | CREÓ USUARIO'; exception when others then r := r||' | no crea usuarios: OK'; end;
  begin perform public.reset_password(ue); r := r||' | CAMBIÓ CLAVE'; exception when others then r := r||' | no cambia claves: OK'; end;
  begin update public.customers set credit_limit = 99999 where id = k; get diagnostics n = row_count; r := r||' | editó clientes: '||n; exception when others then r := r||' | no edita clientes: OK'; end;
  execute 'reset role';

  -- ===== administrador con "Ventas" (sin Inventario/Vender) =====
  update public.profiles set menus = '["ventas"]' where id = ua;
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.sales; r := r||' | admin solo Ventas: ve ventas '||n;
  select count(*) into n from public.products; r := r||', productos '||n;
  select count(*) into n from public.receipts; r := r||', abonos '||n;
  execute 'reset role';

  -- ===== administrador con "Usuarios" y "Configuración" =====
  update public.profiles set menus = '["usuarios","config"]' where id = ua;
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.create_user(c,'Nuevo Vendedor','t.r.nuevo','empleado'); r := r||' | con Usuarios crea usuarios: OK';
  perform public.update_settings('{"iva":16}'); r := r||', con Configuración guarda: OK';
  select count(*) into n from public.product_costs(); r := r||', costos para precios: '||n;
  update public.products set prices = '{"detal":900}' where id = p1; get diagnostics n = row_count; r := r||', ajuste de precios: '||n;
  select count(*) into n from public.sales; r := r||', ventas: '||n;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
