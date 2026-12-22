-- Prueba de sucursales y bodegas (030). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  p1 uuid; p2 uuid; sup uuid; r text := ''; v jsonb; w_main uuid; w_cen uuid; w_dep uuid; b_main uuid; b_cen uuid; sale_v uuid; t text; n numeric;
  pay jsonb := jsonb_build_array(jsonb_build_object('method','usd','amount_native',1000));
  qty_of text := '';
begin
  insert into public.companies(id,name,prefix,rate,address,rif,legal_name,fiscal_provider) values (c,'Bodega Sucursales','BS',100,'Av. Principal 1','J-12345678-9','Bodega Sucursales C.A.','simulador'),(c2,'Otro Comercio','OC',100,null,'J-00000000-0',null,null);
  insert into auth.users(id,email) values (ua,'su1@t.l'),(uv,'su2@t.l'),(ux,'su3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.su.a'),(uv,c,'empleado','Vende','t.su.v'),(ux,c2,'admin','Otro','t.su.x');
  insert into public.products(company_id,code,name,prices,taxable,stock) values (c,'1','Aceite','{"detal":1000}',false,50) returning id into p1;
  insert into public.suppliers(company_id,name) values (c,'Proveedor') returning id into sup;
  select b.id, w.id into b_main, w_main from public.branches b join public.warehouses w on w.branch_id = b.id where b.company_id = c;
  r := r||' | al crear el comercio: '||(select string_agg(b.name||' ('||coalesce(b.address,'sin dirección')||') / '||w.name, ', ') from public.branches b join public.warehouses w on w.branch_id = b.id where b.company_id = c);
  r := r||' | existencia inicial en Bodega principal: '||(select qty from public.product_stock where product_id = p1 and warehouse_id = w_main)
        ||', usuarios en la sucursal principal: '||(select count(*) from public.profiles where company_id = c and branch_id = b_main);

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.save_branch('{"name":"Centro"}'); r := r||' | SEGUNDA SUCURSAL SIN PLAN'; exception when others then r := r||' | plan de 1 sucursal: '||sqlerrm; end;
  execute 'reset role'; update public.companies set max_branches = 2 where id = c; execute 'set local role authenticated';
  b_cen := public.save_branch('{"name":"Centro","address":"Calle 2","city":"Valencia","sii_code":"81234"}');
  select id into w_cen from public.warehouses where branch_id = b_cen;
  w_dep := public.save_warehouse(jsonb_build_object('name','Depósito','branch_id',b_main));
  r := r||' | sucursal Centro con '||(select name from public.warehouses where id = w_cen)||'; bodega Depósito en la principal';
  begin perform public.save_branch('{"name":"Norte"}'); r := r||' | TERCERA SUCURSAL ACEPTADA'; exception when others then r := r||' | tercera sucursal: rechazada'; end;
  begin perform public.save_warehouse(jsonb_build_object('name','depósito','branch_id',b_cen)); r := r||' | BODEGA REPETIDA'; exception when others then r := r||' | bodega con nombre repetido: rechazada'; end;

  perform public.transfer_stock(p1, w_main, w_cen, 20, 'Reposición');
  r := r||' | traslado de 20 a Centro: principal '||(select qty from public.product_stock where product_id = p1 and warehouse_id = w_main)
        ||', Centro '||(select qty from public.product_stock where product_id = p1 and warehouse_id = w_cen)||', total '||(select stock from public.products where id = p1);
  begin perform public.transfer_stock(p1, w_cen, w_main, 21); r := r||' | TRASLADO MAYOR A LO DISPONIBLE'; exception when others then r := r||' | traslado mayor a lo disponible: '||sqlerrm; end;
  begin perform public.transfer_stock(p1, w_cen, (select id from public.warehouses where company_id = c2), 1); r := r||' | TRASLADO A OTRO COMERCIO'; exception when others then r := r||' | traslado a bodega de otro comercio: rechazado'; end;
  perform public.set_user_branch(uv, b_cen);

  -- el vendedor vende desde Centro
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | el vendedor trabaja en: '||(public.my_location()->>'branch')||' / '||(public.my_location()->>'warehouse');
  perform public.open_shift(0,0);
  begin v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',25)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',250))));
    r := r||' | VENDIÓ MÁS QUE LO DE SU BODEGA'; exception when others then r := r||' | vender 25 en Centro: '||sqlerrm; end;
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',5)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',50))));
  sale_v := (v->>'id')::uuid;
  r := r||' | venta del vendedor: '||(select b.name||' / '||w.name from public.sales s join public.branches b on b.id = s.branch_id join public.warehouses w on w.id = s.warehouse_id where s.id = sale_v)
        ||', turno en '||(select b.name from public.shifts s join public.branches b on b.id = s.branch_id where s.user_id = uv and s.status = 'abierto')
        ||', Centro queda '||(select qty from public.product_stock where product_id = p1 and warehouse_id = w_cen);
  begin perform public.transfer_stock(p1, w_cen, w_main, 1); r := r||' | VENDEDOR TRASLADÓ'; exception when others then r := r||' | vendedor no traslada: OK'; end;
  begin perform public.save_branch('{"name":"Mía"}'); r := r||' | VENDEDOR CREÓ SUCURSAL'; exception when others then r := r||' | vendedor no crea sucursales: OK'; end;
  begin insert into public.product_stock(product_id, warehouse_id, company_id, qty) values (p1, w_dep, c, 999); r := r||' | EXISTENCIA ESCRITA DIRECTO'; exception when others then r := r||' | escribir existencia directo: bloqueado'; end;
  begin insert into public.products(company_id,code,name,prices,stock) values (c,'9','Regalo','{"detal":100}',99) returning id into p2;
    r := r||' | producto creado desde la app con existencia 99 queda con '||(select stock from public.products where id = p2);
  exception when others then r := r||' | vendedor no crea productos: OK'; end;

  -- el administrador vende desde la principal, devuelve la venta del vendedor y compra para el Depósito
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  insert into public.products(company_id,code,name,prices,stock) values (c,'8','Sal','{"detal":100}',77) returning id into p2;
  r := r||' | producto creado desde la app con existencia 77 queda con '||(select stock from public.products where id = p2)||' (la existencia entra por ajuste o compra)';
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',10))));
  perform public.create_credit_note(jsonb_build_object('sale_id',sale_v,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'reason','Defectuoso','refund_method','usd'));
  r := r||' | devolución repone en '||(select w.name from public.credit_notes n join public.warehouses w on w.id = n.warehouse_id where n.sale_id = sale_v)
        ||': Centro '||(select qty from public.product_stock where product_id = p1 and warehouse_id = w_cen)||', principal '||(select qty from public.product_stock where product_id = p1 and warehouse_id = w_main);
  v := public.register_purchase(jsonb_build_object('supplier_id',sup,'warehouse_id',w_dep,'paid',true,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',10,'cost',500))));
  r := r||' | compra al Depósito: '||(select qty from public.product_stock where product_id = p1 and warehouse_id = w_dep)
        ||' (compra registrada en '||(select w.name from public.purchases x join public.warehouses w on w.id = x.warehouse_id where x.id = (v->>'id')::uuid)||')';
  n := public.adjust_stock(p1, 'set', 40, 'Conteo', w_dep);
  r := r||' | ajuste del Depósito a 40: '||n||', movimiento en '||(select w.name from public.stock_moves m join public.warehouses w on w.id = m.warehouse_id where m.product_id = p1 and m.ref_type = 'adjust' order by m.created_at desc limit 1);
  r := r||' | total = suma de bodegas: '||((select stock from public.products where id = p1) = (select sum(qty) from public.product_stock where product_id = p1))
        ||' ('||(select stock from public.products where id = p1)||')';
  begin perform public.save_warehouse(jsonb_build_object('id',w_dep,'name','Depósito','active',false)); r := r||' | DESACTIVÓ BODEGA CON EXISTENCIA'; exception when others then r := r||' | desactivar bodega con existencia: '||sqlerrm; end;
  begin perform public.save_branch(jsonb_build_object('id',b_cen,'name','Centro','active',false)); r := r||' | DESACTIVÓ SUCURSAL CON USUARIOS'; exception when others then r := r||' | desactivar sucursal con usuarios: '||sqlerrm; end;
  begin perform public.save_branch(jsonb_build_object('id',b_main,'name','Sucursal principal','active',false)); r := r||' | DESACTIVÓ LA PRINCIPAL'; exception when others then r := r||' | desactivar la principal: '||sqlerrm; end;
  begin perform public.set_user_branch(uv, b_main); r := r||' | CAMBIÓ DE SUCURSAL CON TURNO ABIERTO'; exception when others then r := r||' | cambiar de sucursal con turno abierto: '||sqlerrm; end;
  -- 5b: reportes por sucursal, gasto con sucursal, documento fiscal con la sucursal de la venta
  perform public.register_expense('{"kind":"gasto","category":"Otros","method":"usd","amount_native":1,"description":"Prueba","from_shift":false}');
  v := public.report_range(now() - interval '1 day', now() + interval '1 day');
  r := r||' | reporte: ventas por sucursal '||(select string_agg(b.name||'='||x.n, ', ' order by b.name) from (select e->>'branch_id' bid, count(*) n from jsonb_array_elements(v->'sales') e group by 1) x join public.branches b on b.id::text = x.bid)
        ||'; devoluciones en '||(select string_agg(distinct b.name, ',') from jsonb_array_elements(v->'credits') e join public.branches b on b.id::text = e->>'branch_id')
        ||'; compras en '||(select string_agg(distinct b.name, ',') from jsonb_array_elements(v->'purchases') e join public.branches b on b.id::text = e->>'branch_id')
        ||'; gastos en '||(select string_agg(distinct b.name, ',') from jsonb_array_elements(v->'expenses') e join public.branches b on b.id::text = e->>'branch_id')
        ||'; turnos abiertos no salen; sucursales listadas '||jsonb_array_length(v->'branches')
        ||'; fiscales por sucursal '||(select string_agg(b.name||'='||x.n, ', ' order by b.name) from (select e->>'branch_id' bid, count(*) n from jsonb_array_elements(v->'fiscal') e group by 1) x join public.branches b on b.id::text = x.bid);
  v := public.report_now();
  r := r||' | inventario por bodega en el reporte: '||(select string_agg(w.name||'='||(e->>'qty')::numeric, ', ' order by w.name) from jsonb_array_elements(v->'stock') e join public.warehouses w on w.id::text = e->>'warehouse_id' where e->>'product_id' = p1::text)
        ||' ('||jsonb_array_length(v->'warehouses')||' bodegas)';
  execute 'reset role';
  perform public._fiscal_simulate(id) from public.fiscal_documents where company_id = c and sale_id is not null;
  r := r||' | documento fiscal de la venta de Centro: emisor '||(select payload->'emisor'->>'direccion' from public.fiscal_documents where sale_id = sale_v)
        ||', sucursal '||(select (payload->'emisor'->'sucursal')::text from public.fiscal_documents where sale_id = sale_v)
        ||'; venta de la principal: '||(select (payload->'emisor'->'sucursal'->>'nombre')||' casa matriz '||(payload->'emisor'->'sucursal'->>'casa_matriz') from public.fiscal_documents f join public.sales s on s.id = f.sale_id where s.company_id = c and s.id <> sale_v and f.payload is not null limit 1);
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | registro de actividad: '||(select string_agg(distinct entity, ', ') from public.audit_log where company_id = c and entity in ('sucursal','bodega','usuario'));

  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ux,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | otro comercio ve '||(select count(*) from public.warehouses where company_id = c)||' bodegas y '||(select count(*) from public.product_stock where company_id = c)||' existencias ajenas';
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
