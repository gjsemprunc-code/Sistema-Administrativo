-- Prueba de roles (032): qué puede y qué no puede cada rol. Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ui uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  p1 uuid; p2 uuid; k uuid; sup uuid; w1 uuid; w2 uuid; sale_v uuid; v jsonb; r text := ''; n int; t text;
  one jsonb;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'Roles Prueba','RP',100);
  insert into auth.users(id,email,encrypted_password) values (ua,'ro1@t.l',extensions.crypt('Clave-Adm-1', extensions.gen_salt('bf'))),(us,'ro2@t.l',extensions.crypt('Clave-Sup-1', extensions.gen_salt('bf'))),
    (ui,'ro3@t.l',''),(uc,'ro4@t.l',''),(uv,'ro5@t.l','');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.ro.adm'),(us,c,'supervisor','Sonia Supervisora','t.ro.sup'),
    (ui,c,'inventario','Iván Bodega','t.ro.inv'),(uc,c,'compras','Carla Compras','t.ro.com'),(uv,c,'empleado','Víctor Vende','t.ro.ven');
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1','Aceite',500,'{"detal":1000}',false,50) returning id into p1;
  insert into public.customers(company_id,name,credit_limit) values (c,'Cliente Fiado',1500) returning id into k;
  insert into public.suppliers(company_id,name) values (c,'Proveedor') returning id into sup;
  w1 := public._main_wh(c);

  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  w2 := public.save_warehouse(jsonb_build_object('name','Depósito','branch_id',(select id from public.branches where company_id = c)));
  begin perform public.create_user(c, 'Otro Admin', 't.ro.adm2', 'admin'); r := r||' | ADMIN CREÓ ADMIN'; exception when others then r := r||' | admin no crea administradores: OK'; end;
  v := public.create_user(c, 'Nuevo Supervisor', 't.ro.sup2', 'supervisor');
  r := r||' | admin crea supervisor: '||(select role from public.profiles where username = 't.ro.sup2');
  perform public.update_user(ui, 'Iván Bodega', 'compras'); t := (select role from public.profiles where id = ui); perform public.update_user(ui, 'Iván Bodega', 'inventario');
  r := r||' | admin cambia rol inventario→compras→inventario: '||t||'→'||(select role from public.profiles where id = ui);
  begin perform public.update_user(uv, 'Víctor Vende', 'admin'); r := r||' | ADMIN NOMBRÓ ADMIN'; exception when others then r := r||' | nombrar administrador: '||sqlerrm; end;

  -- vendedor
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | vendedor: secciones '||(select string_agg(m, ',') from unnest(array['inicio','vender','ventas','caja','inventario','compras','gastos','clientes','reportes','usuarios','config']) m where public.has_menu(m));
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',20)))); sale_v := (v->>'id')::uuid;
  begin perform public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',20))));
    r := r||' | CRÉDITO SOBRE EL LÍMITE SIN AUTORIZAR'; exception when others then r := r||' | crédito sobre el límite: '||sqlerrm; end;
  begin perform public.register_sale(jsonb_build_object('customer_id',k,'auth_username','t.ro.sup','auth_password','mala','items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',20))));
    r := r||' | CLAVE MALA ACEPTADA'; exception when others then r := r||' | con clave mala: '||sqlerrm; end;
  begin perform public.register_sale(jsonb_build_object('customer_id',k,'auth_username','t.ro.inv','auth_password','','items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',20))));
    r := r||' | INVENTARIO AUTORIZÓ'; exception when others then r := r||' | usuario de inventario no autoriza: OK'; end;
  v := public.register_sale(jsonb_build_object('customer_id',k,'auth_username','t.ro.sup','auth_password','Clave-Sup-1','items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',20))));
  r := r||' | con clave del supervisor: venta '||(v->>'number');
  perform public.create_credit_note(jsonb_build_object('sale_id',sale_v,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'reason','Defectuoso','refund_method','usd','auth_username','t.ro.sup','auth_password','Clave-Sup-1'));
  r := r||' | devolución autorizada por el supervisor: OK';
  begin insert into public.products(company_id,code,name,prices) values (c,'9','Intruso','{"detal":1}'); r := r||' | VENDEDOR CREÓ PRODUCTO'; exception when others then r := r||' | vendedor no crea productos: OK'; end;
  r := r||' | vendedor ve ventas: '||(select count(*) from public.sales where company_id = c)||', usuarios: '||(select count(*) from public.profiles where company_id = c);

  -- supervisor
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | supervisor: secciones '||(select string_agg(m, ',') from unnest(array['inicio','vender','ventas','caja','inventario','compras','gastos','clientes','reportes','usuarios','config']) m where public.has_menu(m));
  r := r||'; ve ventas: '||(select count(*) from public.sales where company_id = c)||', pagos: '||(select count(*) from public.payments where company_id = c)||', turnos: '||(select count(*) from public.shifts where company_id = c)||', usuarios: '||(select count(*) from public.profiles where company_id = c);
  perform public.shift_expected((select id from public.shifts where user_id = uv and status = 'abierto')); r := r||'; calcula la caja del vendedor: OK';
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',10))));
  r := r||'; vende a crédito sobre el límite sin pedir clave: '||(v->>'number');
  perform public.create_credit_note(jsonb_build_object('sale_id',sale_v,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'reason','Otro','refund_method','usd'));
  r := r||'; devuelve sin clave ajena: OK';
  perform public.register_expense('{"kind":"gasto","category":"Otros","method":"usd","amount_native":1,"description":"Hielo","from_shift":false}'); r := r||'; registra gasto: OK';
  v := public.report_range(now() - interval '1 day', now() + interval '1 day');
  r := r||'; reporte: '||jsonb_array_length(v->'sales')||' ventas, costo visible '||(select coalesce(sum((i->>'cost')::numeric), 0) from jsonb_array_elements(v->'sales') s, jsonb_array_elements(s->'sale_items') i);
  r := r||', inventario costo visible '||(select sum((x->>'cost')::numeric) from jsonb_array_elements(public.report_now()->'products') x)||', product_costs '||(select count(*) from public.product_costs());
  begin perform (select sum(cost) from public.sale_items where company_id = c); r := r||' | SUPERVISOR LEYÓ COSTOS DE ÍTEMS'; exception when others then r := r||'; no lee el costo de los ítems: OK'; end;
  begin perform public.adjust_stock(p1, 'in', 1, 'x'); r := r||' | SUPERVISOR AJUSTÓ'; exception when others then r := r||' | supervisor no ajusta existencia: OK'; end;
  begin perform public.register_purchase(jsonb_build_object('supplier_id',sup,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1,'cost',1)))); r := r||' | SUPERVISOR COMPRÓ'; exception when others then r := r||', no compra: OK'; end;
  begin perform public.create_user(c, 'X', 't.ro.x', 'empleado'); r := r||' | SUPERVISOR CREÓ USUARIO'; exception when others then r := r||', no crea usuarios: OK'; end;
  begin perform public.save_payment_method('{"name":"Cripto","kind":"zelle"}'); r := r||' | SUPERVISOR CREÓ MÉTODO'; exception when others then r := r||', no configura: OK'; end;
  update public.products set prices = '{"detal":1}' where id = p1; r := r||', precio tras intentar cambiarlo: '||(select prices->>'detal' from public.products where id = p1);
  r := r||', ve el registro de actividad: '||(select count(*) from public.audit_log where company_id = c);

  -- inventario
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ui,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | inventario: secciones '||(select string_agg(m, ',') from unnest(array['inicio','vender','ventas','caja','inventario','compras','gastos','clientes','reportes','usuarios','config']) m where public.has_menu(m));
  perform public.adjust_stock(p1, 'in', 10, 'Conteo'); perform public.transfer_stock(p1, w1, w2, 5);
  r := r||'; ajusta y traslada: Depósito '||(select qty from public.product_stock where product_id = p1 and warehouse_id = w2)||'; ve costos: '||(select count(*) from public.product_costs());
  insert into public.products(company_id,code,name,cost,prices,stock) values (c,'2','Arroz',300,'{"detal":700}',40) returning id into p2;
  r := r||'; crea producto con precio: '||(select (prices->>'detal')||' existencia '||stock from public.products where id = p2);
  update public.products set name = 'Aceite 1L', cost = 520 where id = p1; r := r||'; edita nombre y costo: '||(select name from public.products where id = p1);
  begin update public.products set prices = '{"detal":2000}' where id = p1; r := r||' | INVENTARIO CAMBIÓ PRECIO'; exception when others then r := r||'; cambiar precio: '||sqlerrm; end;
  r := r||'; ve movimientos: '||(select count(*) from public.stock_moves where company_id = c)||', ve ventas: '||(select count(*) from public.sales where company_id = c);
  begin perform public.open_shift(0,0); r := r||' | INVENTARIO ABRIÓ TURNO'; exception when others then r := r||'; no abre turno: OK'; end;
  begin perform public.register_purchase(jsonb_build_object('supplier_id',sup,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1,'cost',1)))); r := r||' | INVENTARIO COMPRÓ'; exception when others then r := r||', no compra: OK'; end;
  begin perform public.report_range(now() - interval '1 day', now()); r := r||' | INVENTARIO VIO REPORTES'; exception when others then r := r||', no ve reportes: OK'; end;

  -- compras
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uc,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | compras: secciones '||(select string_agg(m, ',') from unnest(array['inicio','vender','ventas','caja','inventario','compras','gastos','clientes','reportes','usuarios','config']) m where public.has_menu(m));
  insert into public.suppliers(company_id,name) values (c,'Distribuidora Nueva');
  v := public.register_purchase(jsonb_build_object('supplier_id',sup,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',6,'cost',510))));
  perform public.mark_purchase_paid((v->>'id')::uuid);
  r := r||'; crea proveedor, compra y la paga: '||(select number||' '||status from public.purchases where id = (v->>'id')::uuid)||'; ve costos: '||(select count(*) from public.product_costs());
  begin perform public.adjust_stock(p1, 'in', 1, 'x'); r := r||' | COMPRAS AJUSTÓ'; exception when others then r := r||'; no ajusta existencia: OK'; end;
  begin update public.products set prices = '{"detal":2000}' where id = p1; r := r||' | COMPRAS CAMBIÓ PRECIO'; exception when others then r := r||', no cambia precios: OK'; end;
  r := r||', ve ventas: '||(select count(*) from public.sales where company_id = c);

  -- el administrador sí cambia precios; ve costos en reportes
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  update public.products set prices = '{"detal":1200}' where id = p1;
  r := r||' | administrador cambia precio: '||(select prices->>'detal' from public.products where id = p1)
        ||', ve costos en reportes: '||((select coalesce(sum((i->>'cost')::numeric), 0) from jsonb_array_elements(public.report_range(now() - interval '1 day', now() + interval '1 day')->'sales') s, jsonb_array_elements(s->'sale_items') i) > 0);
  r := r||' | autorización registrada: '||(select count(*) from public.audit_log where company_id = c and action like 'Venta a crédito sobre el límite%autorizada por t.ro.sup');
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
