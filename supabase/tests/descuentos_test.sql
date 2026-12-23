-- Prueba de descuentos por monto y tope por rol (038). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); cl uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); ue2 uuid := gen_random_uuid(); ucl uuid := gen_random_uuid(); uecl uuid := gen_random_uuid();
  p1 uuid; pcl uuid; v jsonb; r text := ''; pay jsonb := jsonb_build_array(jsonb_build_object('method','usd','amount_native',200));
  it1 jsonb; it10 jsonb; sid uuid;
begin
  insert into public.companies(id,name,prefix,rate,iva) values (c,'DC Prueba','DC',100,16);
  insert into public.companies(id,name,prefix,rate,country,iva) values (cl,'DC Chile','DH',1,'CL',19);
  insert into auth.users(id,email,encrypted_password) values (ua,'dc1@t.l',extensions.crypt('Clave-Adm-1', extensions.gen_salt('bf'))),(us,'dc2@t.l',extensions.crypt('Clave-Sup-1', extensions.gen_salt('bf'))),
    (us2,'dc3@t.l',extensions.crypt('Clave-Sup-2', extensions.gen_salt('bf'))),(ue,'dc4@t.l',''),(ue2,'dc5@t.l',extensions.crypt('Clave-Emp-2', extensions.gen_salt('bf'))),(ucl,'dc6@t.l',''),(uecl,'dc7@t.l','');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.dc.adm'),(us,c,'supervisor','Sonia','t.dc.sup'),(us2,c,'supervisor','Saúl','t.dc.sup2'),
    (ue,c,'empleado','Elsa','t.dc.emp'),(ue2,c,'empleado','Eva','t.dc.emp2'),(ucl,cl,'admin','Admin CL','t.dc.cl'),(uecl,cl,'empleado','Ema','t.dc.ecl');
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1','Harina',500,'{"detal":1000}',true,0) returning id into p1;
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (cl,'1','Queso',500000,'{"detal":1000000}',true,0) returning id into pcl;
  it1 := jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)); it10 := jsonb_build_array(jsonb_build_object('product_id',p1,'qty',10));
  r := r||' | topes iniciales: '||(select discount_caps::text from public.companies where id = c);

  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.adjust_stock(p1,'set',100,'inicial',null);
  begin perform public.set_discount_caps('{"empleado":{"pct":120},"supervisor":{"pct":30}}'); r := r||' | ACEPTÓ 120%'; exception when others then r := r||' | tope inválido: '||sqlerrm; end;
  perform public.set_discount_caps('{"empleado":{"pct":10,"amt":500},"supervisor":{"pct":30,"amt":null}}');
  r := r||' | topes nuevos: '||(select discount_caps::text||', máximo vendedores '||max_discount::float8 from public.companies where id = c);
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('sale_discount',60,'items',it1,'payments',pay));
  r := r||' | admin 60% sin autorizar: total '||(v->>'total')||', autorizado '||coalesce((select discount_auth::text from public.sales where id = (v->>'id')::uuid),'no');

  -- empleado
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  begin perform public.set_discount_caps('{"empleado":{"pct":100},"supervisor":{"pct":100}}'); r := r||' | EMPLEADO CAMBIÓ TOPES'; exception when others then r := r||' | empleado cambia topes: '||sqlerrm; end;
  v := public.register_sale(jsonb_build_object('items',it1,'payments',pay));
  r := r||' | sin descuento: total '||(v->>'total')||', descuento '||(v->>'discount');
  v := public.register_sale(jsonb_build_object('sale_discount',10,'items',it1,'payments',pay));
  r := r||' | empleado 10% (su tope): total '||(v->>'total');
  -- "déjamelo en $10": monto $1,60 sobre $11,60 → 13,793103% a toda la venta
  begin perform public.register_sale(jsonb_build_object('sale_discount',13.793103,'items',it1,'payments',pay)); r := r||' | PASÓ EL TOPE'; exception when others then r := r||' | monto sobre el tope: '||sqlerrm; end;
  begin perform public.register_sale(jsonb_build_object('sale_discount',13.793103,'auth_username','t.dc.sup','auth_password','mala','items',it1,'payments',pay)); r := r||' | CLAVE MALA'; exception when others then r := r||' | clave equivocada: '||sqlerrm; end;
  begin perform public.register_sale(jsonb_build_object('sale_discount',13.793103,'auth_username','t.dc.emp2','auth_password','Clave-Emp-2','items',it1,'payments',pay)); r := r||' | EMPLEADO AUTORIZÓ'; exception when others then r := r||' | otro empleado autoriza: '||sqlerrm; end;
  v := public.register_sale(jsonb_build_object('sale_discount',13.793103,'auth_username','t.dc.sup','auth_password','Clave-Sup-1','items',it1,'payments',pay));
  sid := (v->>'id')::uuid; r := r||' | autorizado por supervisor: total '||(v->>'total')||', descuento '||(v->>'discount');
  begin perform public.register_sale(jsonb_build_object('sale_discount',8,'items',it10,'payments',pay)); r := r||' | PASÓ EL MONTO'; exception when others then r := r||' | 8% de $100 supera $5: '||sqlerrm; end;
  begin perform public.register_sale(jsonb_build_object('sale_discount',40,'auth_username','t.dc.sup','auth_password','Clave-Sup-1','items',it1,'payments',pay)); r := r||' | SUPERVISOR AUTORIZÓ 40%'; exception when others then r := r||' | 40% con supervisor: '||sqlerrm; end;
  v := public.register_sale(jsonb_build_object('sale_discount',40,'auth_username','t.dc.adm','auth_password','Clave-Adm-1','items',it1,'payments',pay));
  r := r||' | 40% con administrador: total '||(v->>'total');
  begin perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1,'discount',15)),'payments',pay)); r := r||' | PRODUCTO SOBRE EL TOPE'; exception when others then r := r||' | 15% en un producto: '||sqlerrm; end;

  -- supervisor: hasta 30% sin autorizar
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('sale_discount',25,'items',it1,'payments',pay));
  r := r||' | supervisor 25%: total '||(v->>'total')||', autorizado '||coalesce((select discount_auth::text from public.sales where id = (v->>'id')::uuid),'no');
  begin perform public.register_sale(jsonb_build_object('sale_discount',35,'auth_username','t.dc.sup2','auth_password','Clave-Sup-2','items',it1,'payments',pay)); r := r||' | OTRO SUPERVISOR AUTORIZÓ'; exception when others then r := r||' | supervisor 35% con otro supervisor: '||sqlerrm; end;
  v := public.register_sale(jsonb_build_object('sale_discount',35,'auth_username','t.dc.adm','auth_password','Clave-Adm-1','items',it1,'payments',pay));
  r := r||' | supervisor 35% con administrador: total '||(v->>'total');

  -- Chile: monto en pesos
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ucl,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.adjust_stock(pcl,'set',10,'inicial',null);
  perform public.set_discount_caps('{"empleado":{"pct":20,"amt":300000},"supervisor":{"pct":100}}');
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uecl,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  begin perform public.register_sale(jsonb_build_object('sale_discount',10,'items',jsonb_build_array(jsonb_build_object('product_id',pcl,'qty',4)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',60000)))); r := r||' | CHILE PASÓ'; exception when others then r := r||' | Chile 10% de 4 quesos: '||sqlerrm; end;
  v := public.register_sale(jsonb_build_object('sale_discount',2.521008,'items',jsonb_build_array(jsonb_build_object('product_id',pcl,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',20000))));
  r := r||' | Chile "déjamelo en $11.600": total '||(v->>'total');

  execute 'reset role';
  r := r||' | la venta con monto la autorizó '||(select pr.username from public.sales s join public.profiles pr on pr.id = s.discount_auth where s.id = sid);
  r := r||' | reporte: '||(select count(*) from jsonb_array_elements((select public.report_range(now() - interval '1 day', now() + interval '1 day') from (select set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true)) x)->'sales') e where e->>'discount_auth' is not null)||' ventas con autorización';
  r := r||' | registro: '||(select string_agg(action, ' / ' order by id) from public.audit_log where company_id = c and action ~ '(tope|autorizar)');
  raise exception 'RESULTADO:%', r;
end $$;
