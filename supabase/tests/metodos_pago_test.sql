-- Prueba del catálogo de métodos de pago (029). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); cl uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  p1 uuid; p2 uuid; r text := ''; v jsonb; e jsonb; m_bin uuid; m_pm uuid; m_p1 uuid; m_p2 uuid; m_cl uuid; m_cash uuid; k uuid; g bigint; t text;
  one jsonb;
begin
  insert into public.companies(id,name,prefix,rate,igtf) values (c,'Bodega Métodos','BM',100,true);
  insert into public.companies(id,name,prefix,rate,country,iva) values (cl,'Almacén Métodos','AM',1,'CL',19);
  insert into auth.users(id,email) values (ua,'mp1@t.l'),(uv,'mp2@t.l'),(ub,'mp3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.mp.a'),(uv,c,'empleado','Vende','t.mp.v'),(ub,cl,'admin','Admin CL','t.mp.b');
  insert into public.products(company_id,code,name,prices,taxable,stock) values (c,'1','Aceite','{"detal":1000}',false,50) returning id into p1;
  insert into public.customers(company_id,name,credit_limit) values (c,'Ana',100000) returning id into k;
  r := r||' | Venezuela parte con: '||(select string_agg(name||' ('||kind||')', ', ' order by sort) from public.payment_methods where company_id = c);
  r := r||' | Chile parte con: '||(select string_agg(name||' ('||kind||')', ', ' order by sort) from public.payment_methods where company_id = cl);
  select id into m_cl from public.payment_methods where company_id = cl and kind = 'pos' order by sort limit 1;
  select id into m_pm from public.payment_methods where company_id = c and kind = 'pm';
  select id into m_p1 from public.payment_methods where company_id = c and kind = 'pos';

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  m_bin := public.save_payment_method('{"name":"Binance USDT","kind":"zelle","need_ref":true}');
  m_p2 := public.save_payment_method('{"name":"Punto Mercantil","kind":"pos"}');
  r := r||' | admin crea Binance (divisa digital) y un segundo punto: OK';
  begin perform public.save_payment_method('{"name":"binance usdt","kind":"pm"}'); r := r||' | NOMBRE REPETIDO ACEPTADO'; exception when others then r := r||' | nombre repetido: '||sqlerrm; end;
  begin perform public.save_payment_method('{"name":"Fiado 2","kind":"credito"}'); r := r||' | SEGUNDO CRÉDITO ACEPTADO'; exception when others then r := r||' | segundo crédito: '||sqlerrm; end;
  begin perform public.save_payment_method('{"name":"Raro","kind":"cheque"}'); r := r||' | TIPO INVÁLIDO ACEPTADO'; exception when others then r := r||' | tipo inválido: '||sqlerrm; end;
  begin perform public.save_payment_method(jsonb_build_object('id', m_cl, 'name', 'Ajeno')); r := r||' | EDITÓ MÉTODO DE OTRO COMERCIO'; exception when others then r := r||' | método de otro comercio: '||sqlerrm; end;

  perform public.open_shift(0,0);
  -- Binance cobra IGTF como divisa y exige referencia
  begin v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','zelle','method_id',m_bin,'amount_native',10.3))));
    r := r||' | BINANCE SIN REFERENCIA ACEPTADO'; exception when others then r := r||' | Binance sin referencia: '||sqlerrm; end;
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','zelle','method_id',m_bin,'amount_native',10.3,'reference','778899'))));
  select s.igtf, (select n.name from public.payments x join public.payment_methods n on n.id = x.method_id where x.sale_id = s.id) into g, t from public.sales s where number = v->>'number' and company_id = c;
  r := r||' | venta con Binance: IGTF '||g||' (esperado 30), método guardado '||t;
  -- dos puntos de venta y una venta enviada solo con el tipo (aplicación anterior)
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','pos','method_id',m_p1,'amount_native',1000))));
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','pos','method_id',m_p2,'amount_native',2000))));
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','pm','amount_native',1000,'reference','1234'))));
  r := r||' | venta enviada solo con el tipo queda en: '||(select n.name from public.payments x join public.payment_methods n on n.id = x.method_id join public.sales s on s.id = x.sale_id where s.number = v->>'number' and s.company_id = c);
  -- el tipo lo decide el catálogo, no lo que envía la aplicación
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','method_id',m_p1,'amount_native',1000))));
  r := r||' | app envía tipo usd con id de un punto: se guarda como '||(select x.method||', IGTF '||s.igtf from public.payments x join public.sales s on s.id = x.sale_id where s.number = v->>'number' and s.company_id = c);
  -- un método de otro comercio no sirve
  begin v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','pos','method_id',m_cl,'amount_native',1000))));
    r := r||' | MÉTODO DE OTRO COMERCIO ACEPTADO'; exception when others then r := r||' | método de otro comercio en venta: '||sqlerrm; end;
  -- abono y gasto con método del catálogo
  v := public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',3)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',30))));
  perform public.register_receipt(k, m_p2::text, 1000);
  perform public.register_receipt(k, 'pm', 500);
  r := r||' | abonos: '||(select string_agg(n.name||' '||x.amount_native, ', ' order by x.amount_native desc) from public.receipts x join public.payment_methods n on n.id = x.method_id where x.customer_id = k);
  perform public.register_expense(jsonb_build_object('kind','gasto','category','Otros','description','Comisión punto','method_id',m_p2,'amount_native',100,'from_shift',true));
  r := r||' | gasto con Punto Mercantil: '||(select n.name||' '||x.method from public.expenses x join public.payment_methods n on n.id = x.method_id where x.company_id = c);
  -- caja: una línea por método
  e := public.shift_expected((select id from public.shifts where user_id = ua and status = 'abierto'));
  r := r||' | caja tipo pos '||(e->>'pos')||' = Punto de venta '||(e->'metodos'->>m_p1::text)||' + Punto Mercantil '||(e->'metodos'->>m_p2::text)
        ||' | Pago Móvil '||(e->'metodos'->>m_pm::text)||', Binance '||(e->'metodos'->>m_bin::text);
  one := public.close_shift(jsonb_build_object('usd',(e->>'usd')::numeric,'ves',0,'pos',(e->>'pos')::numeric - 50,'metodos',jsonb_build_object(m_p2::text, (e->'metodos'->>m_p2::text)::numeric - 50),'nota','Faltó un voucher del punto'));
  r := r||' | cierre guarda lo contado del Punto Mercantil: '||((select counted->'metodos'->>m_p2::text from public.shifts where user_id = ua order by opened_at desc limit 1)::numeric);
  -- desactivar
  perform public.save_payment_method(jsonb_build_object('id', m_bin, 'name', 'Binance USDT', 'active', false));
  perform public.open_shift(0,0);
  begin v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','zelle','method_id',m_bin,'amount_native',10.3,'reference','1111'))));
    r := r||' | MÉTODO DESACTIVADO ACEPTADO'; exception when others then r := r||' | método desactivado: '||sqlerrm; end;
  v := public.register_sale(jsonb_build_object('created_at', now() - interval '3 hours', 'client_ref', gen_random_uuid(), 'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','zelle','method_id',m_bin,'amount_native',10.3,'reference','2222'))));
  r := r||' | venta sin conexión hecha antes de desactivarlo: aceptada';
  begin perform public.save_payment_method(jsonb_build_object('id', m_pm, 'name', 'Pago Móvil', 'kind', 'usd')); r := r||' | CAMBIÓ EL TIPO CON MOVIMIENTOS'; exception when others then r := r||' | cambiar tipo con movimientos: '||sqlerrm; end;
  r := r||' | registro de actividad: '||(select count(*) from public.audit_log where company_id = c and entity = 'metodo_pago');
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.save_payment_method('{"name":"Mío","kind":"pm"}'); r := r||' | VENDEDOR CREÓ MÉTODO'; exception when others then r := r||' | vendedor no crea métodos: OK'; end;
  begin insert into public.payment_methods(company_id,name,kind) values (c,'Directo','pm'); r := r||' | INSERCIÓN DIRECTA'; exception when others then r := r||' | inserción directa bloqueada: OK'; end;
  r := r||' | vendedor ve '||(select count(*) from public.payment_methods)||' métodos (solo los suyos)';
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',ub,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.save_payment_method('{"name":"Zelle","kind":"zelle"}'); r := r||' | ZELLE EN CHILE ACEPTADO'; exception when others then r := r||' | Chile: '||sqlerrm; end;
  r := r||' | Chile ve '||(select count(*) from public.payment_methods)||' métodos';
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
