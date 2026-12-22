-- Prueba del conteo físico de inventario (037). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); cl uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ui uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); ucl uuid := gen_random_uuid();
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; pcl uuid; wcl uuid; w1 uuid; w2 uuid; k1 uuid; k2 uuid; k3 uuid; v jsonb; r text := '';
begin
  insert into public.companies(id,name,prefix,rate) values (c,'CF Prueba','CF',100);
  insert into public.companies(id,name,prefix,rate,country,iva) values (cl,'CF Chile','CC',1,'CL',19);
  insert into auth.users(id,email) values (ua,'cf1@t.l'),(ui,'cf2@t.l'),(us,'cf3@t.l'),(ue,'cf4@t.l'),(ucl,'cf5@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.cf.adm'),(ui,c,'inventario','Iván','t.cf.inv'),(us,c,'supervisor','Sonia','t.cf.sup'),(ue,c,'empleado','Elsa','t.cf.emp'),(ucl,cl,'admin','Admin CL','t.cf.cl');
  insert into public.products(company_id,code,name,category,cost,prices,taxable,stock) values (c,'1','Harina','Víveres',500,'{"detal":1000}',false,0) returning id into p1;
  insert into public.products(company_id,code,name,category,cost,prices,taxable,stock) values (c,'2','Arroz','Víveres',300,'{"detal":600}',false,0) returning id into p2;
  insert into public.products(company_id,code,name,category,cost,prices,taxable,stock) values (c,'3','Azúcar','Víveres',400,'{"detal":800}',false,0) returning id into p3;
  insert into public.products(company_id,code,name,category,cost,prices,taxable,stock) values (c,'4','Jabón','Limpieza',200,'{"detal":500}',false,0) returning id into p4;
  insert into public.products(company_id,code,name,category,cost,prices,taxable,stock) values (cl,'1','Pan','Panadería',500,'{"detal":1000}',false,0) returning id into pcl;
  w1 := public._main_wh(c); wcl := public._main_wh(cl);
  insert into public.warehouses(company_id,branch_id,name,is_main) values (c,(select branch_id from public.warehouses where id = w1),'Depósito',false) returning id into w2;

  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.adjust_stock(p1,'set',20,'inicial',w1); perform public.adjust_stock(p2,'set',10,'inicial',w1); perform public.adjust_stock(p3,'set',8,'inicial',w1);
  perform public.adjust_stock(p4,'set',5,'inicial',w1); perform public.adjust_stock(p1,'set',7,'inicial',w2);

  -- inventario abre un conteo de Víveres en la bodega principal
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ui,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  v := public.open_stock_count(jsonb_build_object('warehouse_id',w1,'category','Víveres','note','Cierre de mes')); k1 := (v->>'id')::uuid;
  r := r||' | conteo abierto: '||(v->>'number')||', a ciegas '||(select blind from public.stock_counts where id = k1);
  begin perform public.open_stock_count(jsonb_build_object('warehouse_id',w1)); r := r||' | ABRIÓ DOS'; exception when others then r := r||' | segundo en la misma bodega: '||sqlerrm; end;
  v := public.open_stock_count(jsonb_build_object('warehouse_id',w2,'blind',false)); k2 := (v->>'id')::uuid;
  r := r||' | otra bodega a la vez: '||(v->>'number');
  begin perform public.open_stock_count(jsonb_build_object('warehouse_id',w1,'category','Ropa')); r := r||' | CATEGORÍA VACÍA'; exception when others then r := r||' | categoría sin productos: '||sqlerrm; end;

  -- contar: harina 18 (faltan 2), arroz 12 (sobran 2), azúcar igual; jabón no es de la categoría
  perform public.set_count_item(k1, p1, 18); perform public.set_count_item(k1, p2, 11); perform public.set_count_item(k1, p2, 12); perform public.set_count_item(k1, p3, 8);
  begin perform public.set_count_item(k1, p4, 5); r := r||' | CONTÓ FUERA DE CATEGORÍA'; exception when others then r := r||' | fuera de categoría: '||sqlerrm; end;
  begin perform public.set_count_item(k1, p1, -1); r := r||' | ACEPTÓ NEGATIVO'; exception when others then r := r||' | negativo: '||sqlerrm; end;
  r := r||' | anotado: '||(select string_agg(p.name||' '||i.counted::float8||' (sistema '||i.expected::float8||')', ', ' order by p.code) from public.stock_count_items i join public.products p on p.id = i.product_id where count_id = k1);

  -- una venta de 3 harinas y 1 arroz ocurre después de contar y antes de aplicar
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',3),jsonb_build_object('product_id',p2,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',36))));
  r := r||' | empleado ve conteos: '||(select count(*) from public.stock_counts);
  begin perform public.set_count_item(k1, p1, 1); r := r||' | EMPLEADO CONTÓ'; exception when others then r := r||' | empleado cuenta: '||sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.apply_stock_count(k1); r := r||' | SUPERVISOR APLICÓ'; exception when others then r := r||' | supervisor aplica: '||sqlerrm; end;

  -- inventario aplica: corrige solo la diferencia, la venta no se pierde; jabón (sin contar) no cambia
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ui,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  v := public.apply_stock_count(k1);
  r := r||' | aplicado: '||(v->>'counted')||' contados, '||(v->>'differences')||' con diferencia, faltan '||(v->>'missing')||', sobran '||(v->>'over')||', a costo '||(v->>'value');
  execute 'reset role';
  r := r||' | existencia principal: '||(select string_agg(p.name||' '||s.qty::float8, ', ' order by p.code) from public.product_stock s join public.products p on p.id = s.product_id where s.warehouse_id = w1)
        ||' · depósito harina '||(select qty::float8 from public.product_stock where product_id = p1 and warehouse_id = w2)
        ||' · total harina '||(select stock::float8 from public.products where id = p1);
  r := r||' | movimientos: '||(select string_agg(reason||' ('||qty::float8||')', ' / ' order by reason) from public.stock_moves where ref_type = 'count' and ref_id = k1);
  execute 'set local role authenticated';
  begin perform public.set_count_item(k1, p1, 5); r := r||' | CONTÓ EN APLICADO'; exception when others then r := r||' | conteo aplicado: '||sqlerrm; end;
  begin perform public.apply_stock_count(k1); r := r||' | APLICÓ DOS VECES'; exception when others then r := r||' | aplicar de nuevo: '||sqlerrm; end;

  -- anular el del depósito, y un conteo vacío no se aplica
  perform public.set_count_item(k2, p1, 2); perform public.cancel_stock_count(k2);
  r := r||' | anulado: '||(select status from public.stock_counts where id = k2)||', depósito harina sigue '||(select qty::float8 from public.product_stock where product_id = p1 and warehouse_id = w2);
  v := public.open_stock_count(jsonb_build_object('warehouse_id',w1)); k3 := (v->>'id')::uuid;
  begin perform public.apply_stock_count(k3); r := r||' | APLICÓ VACÍO'; exception when others then r := r||' | conteo vacío: '||sqlerrm; end;

  -- administrador ve todo; Chile no ve lo ajeno
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | admin ve: '||(select string_agg(number||' '||status, ', ' order by number) from public.stock_counts);
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ucl,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  r := r||' | Chile ve conteos ajenos: '||(select count(*) from public.stock_counts);
  begin perform public.set_count_item(k3, p1, 1); r := r||' | CONTÓ AJENO'; exception when others then r := r||' | conteo ajeno: '||sqlerrm; end;
  perform public.adjust_stock(pcl,'set',30,'inicial',null);
  v := public.open_stock_count(jsonb_build_object('warehouse_id',wcl));
  perform public.set_count_item((v->>'id')::uuid, pcl, 27.5); v := public.apply_stock_count((v->>'id')::uuid);
  execute 'reset role';
  r := r||' | Chile: faltan '||(v->>'missing')||', a costo '||(v->>'value')||', existencia '||(select stock::float8 from public.products where id = pcl);
  r := r||' | registro: '||(select string_agg(action, ' / ' order by id) from public.audit_log where company_id = c and action ~ 'conteo');
  raise exception 'RESULTADO:%', r;
end $$;
