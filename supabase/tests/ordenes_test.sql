-- Prueba de órdenes de compra con recepción parcial (036, QA-009). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); cl uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ucl uuid := gen_random_uuid();
  p1 uuid; p2 uuid; pcl uuid; s1 uuid; scl uuid; o1 uuid; o2 uuid; o3 uuid; ocl uuid; i1 uuid; i2 uuid; v jsonb; r text := ''; t text; hoy date;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'OC Prueba','OP',100);
  insert into public.companies(id,name,prefix,rate,country,iva) values (cl,'OC Chile','OH',1,'CL',19);
  insert into auth.users(id,email) values (ua,'oc1@t.l'),(uc,'oc2@t.l'),(us,'oc3@t.l'),(ucl,'oc4@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.oc.adm'),(uc,c,'compras','Carla','t.oc.com'),(us,c,'supervisor','Sonia','t.oc.sup'),(ucl,cl,'admin','Admin CL','t.oc.cl');
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1','Harina',400,'{"detal":1000}',false,0) returning id into p1;
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'2','Aceite',800,'{"detal":2000}',false,0) returning id into p2;
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (cl,'1','Pan',500,'{"detal":1000}',false,0) returning id into pcl;

  hoy := public._local_date(c, now());
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uc,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  insert into public.suppliers(company_id,name,credit_days) values (c,'Distribuidora Andes',15) returning id into s1;
  begin perform public.save_purchase_order(jsonb_build_object('supplier_id',s1,'items','[]'::jsonb)); r := r||' | ACEPTÓ ORDEN VACÍA'; exception when others then r := r||' | orden vacía: '||sqlerrm; end;
  v := public.save_purchase_order(jsonb_build_object('supplier_id',s1,'expected_date',(current_date + 3)::text,'note','Entregar en la mañana',
         'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',10,'cost',500), jsonb_build_object('product_id',p2,'qty',4,'cost',900)))); o1 := (v->>'id')::uuid;
  r := r||' | orden creada: '||(v->>'number')||' por '||(v->>'total')||', estado '||(select status from public.purchase_orders where id = o1)
        ||', existencia '||(select string_agg(stock::text, '/' order by code) from public.products where company_id = c)||', compras '||(select count(*) from public.purchases where company_id = c);
  select id into i1 from public.purchase_order_items where order_id = o1 and product_id = p1; select id into i2 from public.purchase_order_items where order_id = o1 and product_id = p2;

  -- modificar antes de recibir
  v := public.save_purchase_order(jsonb_build_object('id',o1,'supplier_id',s1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',10,'cost',500), jsonb_build_object('product_id',p2,'qty',5,'cost',900))));
  r := r||' | modificada: total '||(v->>'total')||', mismo número '||(v->>'number');
  select id into i1 from public.purchase_order_items where order_id = o1 and product_id = p1; select id into i2 from public.purchase_order_items where order_id = o1 and product_id = p2;

  -- primera recepción parcial: 6 harinas (con costo corregido 450) y 0 aceites
  v := public.receive_purchase_order(o1, jsonb_build_object('supplier_doc','F-100','items',jsonb_build_array(jsonb_build_object('item_id',i1,'qty',6,'cost',450), jsonb_build_object('item_id',i2,'qty',0))));
  r := r||' | 1ª recepción: compra '||(v->>'number')||' por '||(v->>'total')||', orden '||(v->>'order_status')
        ||', existencia '||(select string_agg(stock::text, '/' order by code) from public.products where company_id = c)
        ||', deuda '||(select status||' vence en '||(due_date - hoy)||' días' from public.purchases where id = (v->>'id')::uuid);
  begin perform public.receive_purchase_order(o1, jsonb_build_object('items',jsonb_build_array(jsonb_build_object('item_id',i1,'qty',5)))); r := r||' | RECIBIÓ DE MÁS'; exception when others then r := r||' | recibir de más: '||sqlerrm; end;
  begin perform public.receive_purchase_order(o1, jsonb_build_object('items',jsonb_build_array(jsonb_build_object('item_id',i1,'qty',0)))); r := r||' | RECIBIÓ NADA'; exception when others then r := r||' | recepción vacía: '||sqlerrm; end;
  begin perform public.save_purchase_order(jsonb_build_object('id',o1,'supplier_id',s1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',20,'cost',500)))); r := r||' | MODIFICÓ CON RECIBIDO'; exception when others then r := r||' | modificar con recibido: '||sqlerrm; end;
  begin perform public.close_purchase_order(o1, 'no'); r := r||' | CERRÓ SIN MOTIVO'; exception when others then r := r||' | cerrar sin motivo: '||sqlerrm; end;

  -- segunda recepción completa la orden
  v := public.receive_purchase_order(o1, jsonb_build_object('supplier_doc','F-101','paid',true,'items',jsonb_build_array(jsonb_build_object('item_id',i1,'qty',4), jsonb_build_object('item_id',i2,'qty',5))));
  r := r||' | 2ª recepción: compra '||(v->>'number')||' por '||(v->>'total')||' pagada, orden '||(v->>'order_status')
        ||', existencia '||(select string_agg(stock::text, '/' order by code) from public.products where company_id = c)
        ||', compras de la orden '||(select count(*) from public.purchases where order_id = o1);
  begin perform public.receive_purchase_order(o1, jsonb_build_object('items',jsonb_build_array(jsonb_build_object('item_id',i1,'qty',1)))); r := r||' | RECIBIÓ EN RECIBIDA'; exception when others then r := r||' | orden recibida: '||sqlerrm; end;

  -- cerrar con faltante y anular
  v := public.save_purchase_order(jsonb_build_object('supplier_id',s1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',8,'cost',500)))); o2 := (v->>'id')::uuid;
  perform public.receive_purchase_order(o2, jsonb_build_object('items',jsonb_build_array(jsonb_build_object('item_id',(select id from public.purchase_order_items where order_id = o2),'qty',3))));
  r := r||' | cerrar con faltante: '||public.close_purchase_order(o2, 'El proveedor no tiene más harina')||', pendiente '||(select qty - received from public.purchase_order_items where order_id = o2);
  v := public.save_purchase_order(jsonb_build_object('supplier_id',s1,'items',jsonb_build_array(jsonb_build_object('product_id',p2,'qty',2,'cost',900)))); o3 := (v->>'id')::uuid;
  r := r||' | sin recibir: '||public.close_purchase_order(o3, 'Pedido por error')||' ('||(v->>'number')||')';
  begin perform public.receive_purchase_order(o3, jsonb_build_object('items',jsonb_build_array(jsonb_build_object('item_id',(select id from public.purchase_order_items where order_id = o3),'qty',1)))); r := r||' | RECIBIÓ ANULADA'; exception when others then r := r||' | orden anulada: '||sqlerrm; end;

  -- supervisor: no ve ni maneja órdenes
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | supervisor ve órdenes: '||(select count(*) from public.purchase_orders)||'/'||(select count(*) from public.purchase_order_items);
  begin perform public.save_purchase_order(jsonb_build_object('supplier_id',s1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1,'cost',1)))); r := r||' | SUPERVISOR CREÓ'; exception when others then r := r||' | supervisor crea: '||sqlerrm; end;
  begin perform public.receive_purchase_order(o2, '{}'); r := r||' | SUPERVISOR RECIBIÓ'; exception when others then r := r||' | supervisor recibe: '||sqlerrm; end;

  -- administrador ve todo; otra empresa no ve nada
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | admin ve órdenes: '||(select string_agg(number||' '||status, ', ' order by number) from public.purchase_orders);

  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ucl,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | Chile ve órdenes ajenas: '||(select count(*) from public.purchase_orders);
  begin perform public.receive_purchase_order(o2, jsonb_build_object('items','[]'::jsonb)); r := r||' | RECIBIÓ AJENA'; exception when others then r := r||' | orden ajena: '||sqlerrm; end;
  insert into public.suppliers(company_id,name) values (cl,'Panadería Mayorista') returning id into scl;
  v := public.save_purchase_order(jsonb_build_object('supplier_id',scl,'items',jsonb_build_array(jsonb_build_object('product_id',pcl,'qty',20,'cost',50000)))); ocl := (v->>'id')::uuid;
  v := public.receive_purchase_order(ocl, jsonb_build_object('items',jsonb_build_array(jsonb_build_object('item_id',(select id from public.purchase_order_items where order_id = ocl),'qty',12))));
  r := r||' | Chile: '||(select number from public.purchase_orders where id = ocl)||' recibe 12 de 20, compra por '||(v->>'total')||', '||(v->>'order_status')||', existencia '||(select stock from public.products where id = pcl);

  execute 'reset role';
  r := r||' | costo de la harina tras recibir a 450 y 500: '||(select cost from public.products where id = p1);
  r := r||' | registro: '||(select string_agg(action, ' / ' order by id) from public.audit_log where company_id = c and action ~ '(orden|Recibió)');
  raise exception 'RESULTADO:%', r;
end $$;
