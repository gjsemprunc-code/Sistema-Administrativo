-- Prueba de cuentas por pagar (035). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); cl uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ucl uuid := gen_random_uuid();
  p1 uuid; s1 uuid; s2 uuid; scl uuid; pcl uuid; v jsonb; r text := ''; c1 uuid; c2 uuid; c3 uuid; hoy date; mpm uuid; t text;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'CxP Prueba','CP',100);
  insert into public.companies(id,name,prefix,rate,country,iva) values (cl,'CxP Chile','CH',1,'CL',19);
  insert into auth.users(id,email) values (ua,'cp1@t.l'),(uc,'cp2@t.l'),(us,'cp3@t.l'),(ucl,'cp4@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.cp.adm'),(uc,c,'compras','Carla','t.cp.com'),(us,c,'supervisor','Sonia','t.cp.sup'),(ucl,cl,'admin','Admin CL','t.cp.cl');
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1','Harina',500,'{"detal":1000}',false,0) returning id into p1;
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (cl,'1','Pan',500,'{"detal":1000}',false,0) returning id into pcl;
  hoy := public._local_date(c, now());
  select id into mpm from public.payment_methods where company_id = c and kind = 'pm' limit 1;

  -- compras: proveedor con 30 días; compra a plazo, compra con vencimiento indicado, compra pagada al registrar
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uc,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  insert into public.suppliers(company_id,name,credit_days) values (c,'Distribuidora 30 días',30) returning id into s1;
  insert into public.suppliers(company_id,name) values (c,'Contado') returning id into s2;
  v := public.register_purchase(jsonb_build_object('supplier_id',s1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',10,'cost',500)))); c1 := (v->>'id')::uuid;
  r := r||' | compra a 30 días: vence en '||((select due_date from public.purchases where id = c1) - hoy)||' días, estado '||(select status from public.purchases where id = c1);
  v := public.register_purchase(jsonb_build_object('supplier_id',s1,'due_date',(hoy + 7)::text,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',4,'cost',500)))); c2 := (v->>'id')::uuid;
  r := r||' | vencimiento indicado: '||((select due_date from public.purchases where id = c2) - hoy)||' días';
  v := public.register_purchase(jsonb_build_object('supplier_id',s2,'paid',true,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2,'cost',500)))); c3 := (v->>'id')::uuid;
  r := r||' | pagada al registrar: '||(select status||', pagado '||paid||', vence '||coalesce(due_date::text,'—') from public.purchases where id = c3);
  r := r||' | proveedor de contado: vencimiento '||coalesce((select due_date::text from public.purchases where supplier_id = s2 and id <> c3), 'ninguno');

  -- pagos parciales: $20 en efectivo, Bs 1.000 (=$10) por Pago Móvil con referencia; intento de pagar de más
  v := public.pay_purchase(c1, jsonb_build_object('method','usd','amount_native',20));
  r := r||' | pago $20: '||(v->>'status')||', saldo '||(v->>'balance');
  begin perform public.pay_purchase(c1, jsonb_build_object('method_id',mpm,'amount_native',1000)); r := r||' | ACEPTÓ SIN REFERENCIA'; exception when others then r := r||' | Pago Móvil sin referencia: '||sqlerrm; end;
  v := public.pay_purchase(c1, jsonb_build_object('method_id',mpm,'amount_native',1000,'reference','123456'));
  r := r||' | Bs 1.000 a tasa 100: saldo '||(v->>'balance')||', tasa guardada '||(select rate from public.supplier_payments where purchase_id = c1 and method = 'pm');
  begin perform public.pay_purchase(c1, jsonb_build_object('method','usd','amount_native',30)); r := r||' | PAGÓ DE MÁS'; exception when others then r := r||' | pagar de más: '||sqlerrm; end;
  begin perform public.pay_purchase(c1, jsonb_build_object('method','usd','amount_native',5,'from_shift',true)); r := r||' | RETIRO SIN TURNO'; exception when others then r := r||' | del efectivo sin turno: '||sqlerrm; end;
  v := public.pay_purchase(c1, jsonb_build_object('method','usd','amount_native',20));
  r := r||' | completa: '||(v->>'status')||', pagos '||(select count(*) from public.supplier_payments where purchase_id = c1);
  begin perform public.pay_purchase(c1, jsonb_build_object('method','usd','amount_native',1)); r := r||' | PAGÓ UNA PAGADA'; exception when others then r := r||' | compra ya pagada: '||sqlerrm; end;
  begin perform public.pay_purchase(c2, jsonb_build_object('method','credito','amount_native',1)); r := r||' | PAGÓ CON CRÉDITO'; exception when others then r := r||' | crédito de la casa: '||sqlerrm; end;

  -- supervisor: no ve ni paga compras
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.pay_purchase(c2, jsonb_build_object('method','usd','amount_native',1)); r := r||' | SUPERVISOR PAGÓ'; exception when others then r := r||' | supervisor no paga: OK'; end;
  r := r||' | supervisor ve pagos: '||(select count(*) from public.supplier_payments);

  -- administrador: pago del efectivo de su turno (retiro que cuadra la caja) y marcar como pagada con saldo
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(10, 0);
  begin perform public.pay_purchase(c2, jsonb_build_object('method','usd','amount_native',15,'from_shift',true)); r := r||' | SACÓ MÁS DE LO QUE HAY'; exception when others then r := r||' | caja sin suficiente: '||sqlerrm; end;
  begin perform public.pay_purchase(c2, jsonb_build_object('method_id',mpm,'amount_native',100,'reference','9999','from_shift',true)); r := r||' | PAGO MÓVIL DE LA CAJA'; exception when others then r := r||' | Pago Móvil de la caja: '||sqlerrm; end;
  v := public.pay_purchase(c2, jsonb_build_object('method','usd','amount_native',8,'from_shift',true));
  r := r||' | $8 del turno: '||(v->>'status')||', retiro '||(select category||' · '||description from public.expenses where id = (select expense_id from public.supplier_payments where purchase_id = c2))
        ||', caja esperada '||(public.shift_expected((select id from public.shifts where user_id = ua and status = 'abierto'))->>'usd');
  perform public.mark_purchase_paid(c2);
  r := r||' | marcar como pagada: '||(select status||', pagado '||paid||'/'||total from public.purchases where id = c2)||', pago sin detalle '||(select usd from public.supplier_payments where purchase_id = c2 and method is null);
  r := r||' | admin ve pagos: '||(select count(*) from public.supplier_payments);

  -- Chile: pagos en pesos
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ucl,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  insert into public.suppliers(company_id,name,credit_days) values (cl,'Panadería Mayorista',15) returning id into scl;
  v := public.register_purchase(jsonb_build_object('supplier_id',scl,'items',jsonb_build_array(jsonb_build_object('product_id',pcl,'qty',10,'cost',100000))));
  v := public.pay_purchase((v->>'id')::uuid, jsonb_build_object('method','usd','amount_native',4000));
  r := r||' | Chile: abono $4.000 de $10.000, saldo '||(v->>'balance')||', '||(v->>'status');

  execute 'reset role';
  r := r||' | registro: '||(select string_agg(action, ' / ' order by created_at) from public.audit_log where company_id = c and (action like 'Pagó%' or action like 'Marcó%'));
  raise exception 'RESULTADO:%', r;
end $$;
