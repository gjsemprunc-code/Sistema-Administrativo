-- Prueba de las funciones del servidor (se deshace al final con un error intencional).
do $$
declare
  sup uuid := (select id from public.profiles where role = 'super' limit 1);
  r text := ''; j jsonb; c uuid; adm uuid; ven uuid; p1 uuid; p2 uuid; p3 uuid; k uuid; sup2 uuid; v jsonb; sale uuid; e jsonb; n int; ok boolean;
  procedure_dummy int;
begin
  -- helper: actuar como un usuario
  -- (se repite set_config + set local role en cada bloque)
  ---------------- SUPER: crear comercio y usuarios ----------------
  perform set_config('request.jwt.claims', json_build_object('sub',sup,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  j := public.create_company('{"name":"Ferretería Prueba","business_type":"Ferretería","rif":"J-1","plan":"pro","prefix":"f-t!","admin_name":"Andrés Admin","admin_username":"test.ferre.admin"}');
  c := (j->>'company_id')::uuid; r := r || ' | comercio creado, clave de ' || length(j->>'password') || ' caracteres';
  r := r || ' | prefijo saneado: ' || (select prefix from public.companies where id = c);
  adm := (select id from public.profiles where username = 'test.ferre.admin');
  j := public.create_user(c, 'María Vendedora', 'test.ferre.ventas', 'empleado'); ven := (select id from public.profiles where username = 'test.ferre.ventas');
  begin perform public.create_user(c, 'Otro', 'test.ferre.ventas', 'empleado'); r := r || ' | DUPLICADO PERMITIDO'; exception when others then r := r || ' | usuario duplicado rechazado: OK'; end;
  execute 'reset role';
  r := r || ' | usuario Auth confirmado con identidad: ' || (select count(*) from auth.identities where user_id = ven) || ', correo ' || (select email from auth.users where id = ven);

  ---------------- ADMIN: configuración, catálogo ----------------
  perform set_config('request.jwt.claims', json_build_object('sub',adm,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.set_rate(250); perform public.update_settings('{"igtf":true,"taxpayer":"especial","max_discount":10}');
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1000','Martillo',520,'{"detal":850,"mayor":748}',true,25) returning id into p1;
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1001','Aceite',255,'{"detal":320,"mayor":282}',true,14) returning id into p2;
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1002','Harina',92,'{"detal":120,"mayor":106}',false,38) returning id into p3;
  -- desde la aplicación la existencia inicial entra por ajuste (030): el producto se crea en 0
  r := r || ' | producto creado con existencia queda en: ' || (select stock from public.products where id = p1);
  perform public.adjust_stock(p1, 'in', 25, 'Existencia inicial'); perform public.adjust_stock(p2, 'in', 14, 'Existencia inicial'); perform public.adjust_stock(p3, 'in', 38, 'Existencia inicial');
  insert into public.customers(company_id,name,doc,price_list,credit_limit) values (c,'Ramón Díaz','V-9876543','detal',2000) returning id into k;
  begin perform public.create_user(c, 'Intruso', 'test.ferre.admin2', 'admin'); r := r || ' | ADMIN CREÓ ADMIN'; exception when others then r := r || ' | admin no crea administradores: OK'; end;
  begin perform public.create_company('{"name":"X","admin_name":"X","admin_username":"test.xx"}'); r := r || ' | ADMIN CREÓ COMERCIO'; exception when others then r := r || ' | admin no crea comercios: OK'; end;
  execute 'reset role';

  ---------------- VENDEDOR: turno y ventas ----------------
  perform set_config('request.jwt.claims', json_build_object('sub',ven,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments','[]'::jsonb)); r := r || ' | VENDIÓ SIN TURNO'; exception when others then r := r || ' | sin turno no vende: OK'; end;
  perform public.open_shift(20, 500);
  -- 1) IVA: 2 aceites a $3.20 + 16% = 742; pago exacto en Bs
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p2,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','ves','amount_native',1855))));
  r := r || ' | IVA: sub '||(v->>'subtotal')||' iva '||(v->>'iva')||' total '||(v->>'total')||' (esperado 640/102/742)';
  r := r || ' | existencia aceite: ' || (select stock from public.products where id = p2) || ' (esperado 12)';
  -- 2) IGTF: martillo $9.86 pagado con billete de $20
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',20))));
  r := r || ' | IGTF billete $20: igtf '||(v->>'igtf')||' vuelto '||(v->>'change')||' (esperado 30/984)';
  -- 3) pago parcial $5 en divisas + resto Pago Móvil
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',5),jsonb_build_object('method','pm','amount_native',1250,'reference','445566'))));
  r := r || ' | IGTF parcial $5: igtf '||(v->>'igtf')||' (esperado 15)';
  -- 4) referencia obligatoria y pago insuficiente
  begin perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p3,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','pm','amount_native',300)))); r := r || ' | PM SIN REFERENCIA'; exception when others then r := r || ' | Pago Móvil sin referencia rechazado: OK'; end;
  begin perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p3,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',0.5)))); r := r || ' | PAGO INSUFICIENTE ACEPTADO'; exception when others then r := r || ' | pago insuficiente rechazado: OK'; end;
  -- 5) descuentos: tope 10%
  begin perform public.register_sale(jsonb_build_object('sale_discount',5,'items',jsonb_build_array(jsonb_build_object('product_id',p3,'qty',1,'discount',10)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',5)))); r := r || ' | DESCUENTO 14.5% ACEPTADO'; exception when others then r := r || ' | descuento combinado sobre el tope rechazado: OK'; end;
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p3,'qty',2,'discount',10)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',5))));
  r := r || ' | descuento 10%: sub '||(v->>'subtotal')||' desc '||(v->>'discount')||' (esperado 216/24)';
  -- 6) el vendedor no puede usar la lista mayor sin cliente
  v := public.register_sale(jsonb_build_object('price_list','mayor','items',jsonb_build_array(jsonb_build_object('product_id',p3,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',5))));
  r := r || ' | vendedor con lista mayor forzada cobra detal: ' || (v->>'subtotal') || ' (esperado 120)';
  -- 7) crédito con límite $20
  begin perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',9.86)))); r := r || ' | CRÉDITO SIN CLIENTE'; exception when others then r := r || ' | crédito sin cliente rechazado: OK'; end;
  v := public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',9.86))));
  sale := (v->>'id')::uuid; r := r || ' | deuda tras crédito: ' || public.customer_balance(k) || ' (esperado 986)';
  begin perform public.register_sale(jsonb_build_object('customer_id',k,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','credito','amount_native',19.72)))); r := r || ' | LÍMITE SUPERADO ACEPTADO'; exception when others then r := r || ' | límite de crédito respetado: OK'; end;
  -- 8) existencia y precios manipulados
  begin perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',999)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',99999)))); r := r || ' | VENDIÓ SIN EXISTENCIA'; exception when others then r := r || ' | sin existencia rechazado: OK'; end;
  -- 9) idempotencia: misma venta enviada dos veces (sincronización)
  v := public.register_sale(jsonb_build_object('client_ref','11111111-1111-1111-1111-111111111111','items',jsonb_build_array(jsonb_build_object('product_id',p3,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',5))));
  v := public.register_sale(jsonb_build_object('client_ref','11111111-1111-1111-1111-111111111111','items',jsonb_build_array(jsonb_build_object('product_id',p3,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',5))));
  r := r || ' | reenvío no duplica: ' || coalesce(v->>'duplicate','false');
  r := r || ' | numeración consecutiva: ' || (select string_agg(number, ',' order by number) from public.sales where company_id = c);
  -- 10) devolución por el vendedor: clave incorrecta y correcta (la clave del admin la conoce el sistema; se prueba la incorrecta)
  begin perform public.create_credit_note(jsonb_build_object('sale_id',sale,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'reason','Defectuoso','refund_method','saldo','auth_username','test.ferre.admin','auth_password','mala')); r := r || ' | DEVOLUCIÓN CON CLAVE MALA'; exception when others then r := r || ' | devolución con clave incorrecta rechazada: OK'; end;
  -- 11) gasto del turno mayor al efectivo
  begin perform public.register_expense('{"kind":"gasto","category":"Flete","description":"Flete","method":"usd","amount_native":9999}'); r := r || ' | RETIRO SIN EFECTIVO'; exception when others then r := r || ' | retiro mayor al efectivo rechazado: OK'; end;
  perform public.register_expense('{"kind":"gasto","category":"Flete","description":"Flete","method":"usd","amount_native":5}');
  e := public.shift_expected((select id from public.shifts where user_id = ven and status='abierto'));
  r := r || ' | caja esperada $' || (e->>'usd') || ' Bs ' || (e->>'ves');
  begin perform public.adjust_stock(p1,'in',5,'x'); r := r || ' | VENDEDOR AJUSTÓ'; exception when others then r := r || ' | vendedor no ajusta inventario: OK'; end;
  execute 'reset role';

  ---------------- ADMIN: devolución, compra, conciliación ----------------
  perform set_config('request.jwt.claims', json_build_object('sub',adm,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.create_credit_note(jsonb_build_object('sale_id',sale,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'reason','Defectuoso','refund_method','usd')); r := r || ' | CRÉDITO REINTEGRADO EN EFECTIVO'; exception when others then r := r || ' | venta a crédito no reintegra efectivo: OK'; end;
  v := public.create_credit_note(jsonb_build_object('sale_id',sale,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'reason','Defectuoso','refund_method','saldo'));
  r := r || ' | nota ' || (v->>'number') || ', deuda queda ' || public.customer_balance(k) || ', venta ' || (select status from public.sales where id = sale);
  begin perform public.create_credit_note(jsonb_build_object('sale_id',sale,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'reason','Otra vez','refund_method','saldo')); r := r || ' | DEVOLVIÓ DOS VECES'; exception when others then r := r || ' | no se devuelve dos veces: OK'; end;
  insert into public.suppliers(company_id,name) values (c,'Proveedor X');
  v := public.register_purchase(jsonb_build_object('supplier_id',(select id from public.suppliers where company_id=c),'items',jsonb_build_array(jsonb_build_object('product_id',p3,'qty',10,'cost',100))));
  r := r || ' | compra ' || (v->>'number') || ', costo harina ' || (select cost from public.product_costs() where id=p3);
  perform public.verify_payment((select id from public.payments where company_id=c and method='pm' limit 1));
  r := r || ' | pagos verificados: ' || (select count(*) from public.payments where company_id=c and verified);
  r := r || ' | movimientos de inventario: ' || (select count(*) from public.stock_moves where company_id=c);
  r := r || ' | registros de actividad: ' || (select count(*) from public.audit_log where company_id=c);
  execute 'reset role';

  ---------------- SUPER: suspender y reiniciar clave ----------------
  perform set_config('request.jwt.claims', json_build_object('sub',sup,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  j := public.reset_password(ven); r := r || ' | nueva clave generada (' || length(j->>'password') || ' car.)';
  perform public.set_company_status(c, 'suspendido');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',ven,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.open_shift(0,0); r := r || ' | SUSPENDIDO OPERA'; exception when others then r := r || ' | comercio suspendido no opera: OK'; end;
  r := r || ' | whoami suspendido: ' || coalesce(public.whoami()::text, 'nulo');
  execute 'reset role';

  raise exception 'RESULTADO%', r;
end $$;
