-- Prueba de cuentas por cobrar con plazo (034). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  p1 uuid; k uuid; k2 uuid; v jsonb; r text := ''; s1 uuid; s2 uuid; s3 uuid; hoy date;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'CxC Prueba','CX',100);
  insert into auth.users(id,email,encrypted_password) values (ua,'cx1@t.l',''),(us,'cx2@t.l',extensions.crypt('Clave-Sup-1', extensions.gen_salt('bf'))),(uv,'cx3@t.l','');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.cx.adm'),(us,c,'supervisor','Sonia','t.cx.sup'),(uv,c,'empleado','Víctor','t.cx.ven');
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1','Arroz',500,'{"detal":1000}',false,0) returning id into p1;
  hoy := public._local_date(c, now());

  -- administrador: existencia, cliente con 15 días de crédito
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.adjust_stock(p1, 'in', 100, 'inicial');
  insert into public.customers(company_id,name,credit_limit,credit_days) values (c,'Doña Rosa',100000,15) returning id into k;
  insert into public.customers(company_id,name) values (c,'Sin Plazo') returning id into k2;
  perform public.open_shift(0,0);

  -- vendedor: no puede dar plazo al crear clientes
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin insert into public.customers(company_id,name,credit_days) values (c,'Plazo Vendedor',30); r := r||' | VENDEDOR DIO PLAZO'; exception when others then r := r||' | vendedor no da días de crédito: OK'; end;
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',3)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',30)))); s1 := (v->>'id')::uuid;
  r := r||' | venta a crédito vence en '||((select due_date from public.sales where id = s1) - hoy)||' días';
  v := public.register_sale(jsonb_build_object('customer_id',k2,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',10))));
  r := r||' | cliente sin plazo: vencimiento '||coalesce((select due_date::text from public.sales where id = (v->>'id')::uuid), 'ninguno');
  v := public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',20)))); s2 := (v->>'id')::uuid;

  -- simular el paso del tiempo: la primera venta venció hace 40 días, la segunda hace 5
  execute 'reset role';
  update public.sales set created_at = now() - interval '55 days', due_date = hoy - 40 where id = s1;
  update public.sales set created_at = now() - interval '20 days', due_date = hoy - 5 where id = s2;
  v := public._customer_aging(k);
  r := r||' | Doña Rosa: vencido '||(v->>'overdue')||' desde '||((v->>'oldest_due')::date = hoy - 40)||', 1-30: '||(v->>'d1_30')||', 31-60: '||(v->>'d31_60')||', por vencer: '||(v->>'por_vencer');

  -- vendedor: al contado sí; a crédito bloqueado; clave mala; con la clave del supervisor
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  v := public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',10))));
  r := r||' | al contado con deuda vencida: '||(v->>'number');
  begin perform public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',10))));
    r := r||' | VENDIÓ A CRÉDITO CON DEUDA VENCIDA'; exception when others then r := r||' | a crédito con deuda vencida: '||sqlerrm; end;
  begin perform public.register_sale(jsonb_build_object('customer_id',k,'auth_username','t.cx.sup','auth_password','mala','items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',10))));
    r := r||' | ACEPTÓ CLAVE MALA'; exception when others then r := r||' | clave mala: '||sqlerrm; end;
  v := public.register_sale(jsonb_build_object('customer_id',k,'auth_username','t.cx.sup','auth_password','Clave-Sup-1','items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',10)))); s3 := (v->>'id')::uuid;
  r := r||' | con la clave del supervisor: '||(v->>'number');
  v := public.customer_aging(k);
  r := r||' | ficha: saldo '||(v->>'balance')||', vencido '||(v->>'overdue')||', ventas pendientes '||jsonb_array_length(v->'sales');
  begin update public.customers set credit_days = 60 where id = k; exception when others then null; end;
  r := r||' | plazo tras intento del vendedor: '||(select credit_days from public.customers where id = k);

  -- abono parcial de $35: paga primero la venta más antigua ($30) y $5 de la siguiente
  perform public.register_receipt(k, 'usd', 35);
  execute 'reset role';
  v := public._customer_aging(k);
  r := r||' | tras abonar $35: vencido '||(v->>'overdue')||' (solo la segunda), saldo '||public._customer_balance(k);
  r := r||' | pendiente por venta: '||(select string_agg(o.pending::text, ',' order by o.created_at) from public._customer_open(k) o);

  -- días de gracia: con 7 días la deuda de hace 5 días aún no bloquea
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.set_credit_grace(7); r := r||' | VENDEDOR CAMBIÓ GRACIA'; exception when others then r := r||' | vendedor no cambia la gracia: OK'; end;
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.set_credit_grace(7);
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  v := public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',10))));
  r := r||' | con 7 días de gracia y 5 de atraso vende a crédito: '||(v->>'number');

  -- supervisor: vende a crédito con deuda vencida sin pedir clave; ve la antigüedad en el reporte
  execute 'reset role'; update public.companies set credit_grace = 0 where id = c;
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  update public.customers set credit_days = 20 where id = k2;
  r := r||' | supervisor cambia el plazo desde la ficha: '||(select credit_days from public.customers where id = k2);
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',10))));
  r := r||' | supervisor vende a crédito sin pedir clave: '||(v->>'number');
  v := (select x from jsonb_array_elements(public.report_now()->'customers') x where x->>'name' = 'Doña Rosa');
  r := r||' | reporte: saldo '||(v->>'balance')||', días '||(v->>'credit_days')||', 1-30 '||(v->>'d1_30')||', por vencer '||(v->>'por_vencer');

  execute 'reset role';
  r := r||' | registro: '||(select string_agg(regexp_replace(action, '\$[0-9.,]+', '$X'), ' / ' order by created_at) from public.audit_log where company_id = c and (action like '%vencida%' or action like '%gracia%'));
  raise exception 'RESULTADO:%', r;
end $$;
