-- Prueba de reportes y panel (039). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ue uuid := gen_random_uuid();
  p1 uuid; p2 uuid; p3 uuid; sa uuid; sb uuid; b2 uuid; w1 uuid; w2 uuid; v jsonb; r text := ''; j jsonb; x jsonb; c1 uuid;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'RP Prueba','RP',100);
  insert into auth.users(id,email) values (ua,'rp1@t.l'),(us,'rp2@t.l'),(ue,'rp3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.rp.adm'),(us,c,'supervisor','Sonia','t.rp.sup'),(ue,c,'empleado','Elsa','t.rp.emp');
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1','Harina',400,'{"detal":1000}',false,0) returning id into p1;
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'2','Aceite',800,'{"detal":2000}',false,0) returning id into p2;
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'3','Clavos',100,'{"detal":300}',false,0) returning id into p3;
  w1 := public._main_wh(c);
  insert into public.branches(company_id,name) values (c,'Sucursal Norte') returning id into b2;
  insert into public.warehouses(company_id,branch_id,name,is_main) values (c,b2,'Bodega Norte',true) returning id into w2;

  -- compras: Andes dos veces (harina a 400 y luego 500; pago parcial) y Llanos una vez
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  insert into public.suppliers(company_id,name) values (c,'Distribuidora Andes') returning id into sa;
  insert into public.suppliers(company_id,name) values (c,'Llanos C.A.') returning id into sb;
  v := public.register_purchase(jsonb_build_object('supplier_id',sa,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',20,'cost',400),jsonb_build_object('product_id',p2,'qty',5,'cost',800)))); c1 := (v->>'id')::uuid;
  perform public.pay_purchase(c1, jsonb_build_object('method','usd','amount_native',50));
  perform public.register_purchase(jsonb_build_object('supplier_id',sa,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',10,'cost',500))));
  perform public.register_purchase(jsonb_build_object('supplier_id',sb,'paid',true,'items',jsonb_build_array(jsonb_build_object('product_id',p3,'qty',100,'cost',100))));
  perform public.transfer_stock(p3, w1, w2, 40, 'surtir Norte');
  perform public.open_shift(0,0);
  perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',6),jsonb_build_object('product_id',p2,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',100))));
  perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',3)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',100))));
  -- una venta vieja de aceite (hace 40 días) cuenta en 90 días pero no en 30
  execute 'reset role';
  update public.stock_moves set created_at = now() - interval '40 days' where company_id = c and ref_type = 'sale' and product_id = p2;
  execute 'set local role authenticated';

  j := public.report_range(now() - interval '1 day', now() + interval '1 day');
  r := r||' | compras con pagado: '||(select string_agg(e->>'number'||' '||(e->>'total')||'/'||(e->>'paid'), ', ' order by e->>'number') from jsonb_array_elements(j->'purchases') e);
  r := r||' | productos de compras: '||(select string_agg((e->>'name')||' '||(e->>'qty')::float8||'×'||(e->>'cost'), ', ' order by e->>'number', e->>'name') from jsonb_array_elements(j->'purchase_items') e);
  j := public.report_stock_age(null);
  r := r||' | antigüedad todo: '||(select string_agg((select name from public.products where id = (e->>'id')::uuid)||' exist. '||(e->>'stock')::float8||', 30d '||(e->>'sold30')::float8||', 90d '||(e->>'sold90')::float8
        ||', vendió '||case when e->>'last_sale' is null then 'nunca' else 'sí' end||', entrada '||case when e->>'last_in' is null then 'no' else 'sí' end, ' / ' order by e->>'stock') from jsonb_array_elements(j) e);
  j := public.report_stock_age(b2);
  r := r||' | sucursal Norte: '||(select string_agg((select name from public.products where id = (e->>'id')::uuid)||' '||(e->>'stock')::float8||case when e->>'last_in' is not null then ' (entró)' else '' end, ', ' order by (select code from public.products where id = (e->>'id')::uuid)) from jsonb_array_elements(j) e);

  -- supervisor: ve antigüedad pero no los productos de las compras (sin costos)
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  j := public.report_range(now() - interval '1 day', now() + interval '1 day');
  r := r||' | supervisor: compras '||jsonb_array_length(j->'purchases')||', productos de compras '||jsonb_array_length(j->'purchase_items')||', antigüedad '||jsonb_array_length(public.report_stock_age(null));
  -- empleado: sin acceso
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.report_stock_age(null); r := r||' | EMPLEADO VIO'; exception when others then r := r||' | empleado: '||sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.report_stock_age(gen_random_uuid()); r := r||' | SUCURSAL AJENA'; exception when others then r := r||' | sucursal ajena: '||sqlerrm; end;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
