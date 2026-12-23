-- Prueba de "Cambiar a factura" (040). Sin super admin: la emisión se activa con SQL. Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); cl uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); ue2 uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  p1 uuid; p2 uuid; kv uuid; kv2 uuid; kn uuid; kr uuid; k1 uuid; k2 uuid; v jsonb; s1 uuid; s2 uuid; s3 uuid; s4 uuid; s5 uuid; s6 uuid; sc uuid; r text := ''; x record; n int;
  procedure_as text;
begin
  insert into public.companies(id,name,prefix,rate,rif,legal_name,fiscal_provider) values (c,'CF Bodega','CF',100,'J-12345678-9','CF Bodega C.A.','simulador');
  insert into public.companies(id,name,prefix,rate,country,iva,rif,legal_name,giro,fiscal_provider) values (cl,'CF Almacén','CA',1,'CL',19,'76.086.428-5','CF Almacén SpA','Almacén','simulador');
  insert into auth.users(id,email) values (ua,'cf1@t.l'),(us,'cf2@t.l'),(ue,'cf3@t.l'),(ue2,'cf4@t.l'),(uc,'cf5@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.cf.a'),(us,c,'supervisor','Sonia','t.cf.s'),(ue,c,'empleado','Elsa','t.cf.e'),(ue2,c,'empleado','Ernesto','t.cf.e2'),(uc,cl,'admin','Admin CL','t.cf.c');
  insert into public.products(company_id,code,name,prices,taxable,stock) values (c,'1','Harina','{"detal":1000}',true,0) returning id into p1;
  insert into public.products(company_id,code,name,prices,taxable,stock) values (cl,'1','Pan','{"detal":100000}',true,0) returning id into p2;
  insert into public.customers(company_id,name,doc) values (c,'Inversiones Lara','J-30123456-7') returning id into kv;
  insert into public.customers(company_id,name,doc) values (c,'Pedro Pérez','V-12345678') returning id into kv2;
  insert into public.customers(company_id,name) values (c,'Sin documento') returning id into kn;
  insert into public.customers(company_id,name,doc) values (c,'Comercial RECHAZO','J-30999888-1') returning id into kr;
  insert into public.customers(company_id,name,doc) values (cl,'Cliente sin giro','11.111.111-1') returning id into k1;
  insert into public.customers(company_id,name,doc,giro,address,comuna) values (cl,'Constructora Andes SpA','76.086.428-5','Construcción','Av. Siempre Viva 123','Ñuñoa') returning id into k2;

  -- existencia inicial y turnos
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.adjust_stock(p1,'set',50,'inicial',null);
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uc,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.adjust_stock(p2,'set',50,'inicial',null); perform public.open_shift(0,0);
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ue2,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);

  -- Venezuela: venta a consumidor final con factura; la cajera la cambia a factura con cliente
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',30)))); s1 := (v->>'id')::uuid;
  perform public.fiscal_send((v->>'fiscal_id')::uuid);
  v := public.change_to_factura(s1, kv);
  r := r||' | cambio VE: nota de crédito '||(v->'nc'->>'status')||' folio '||(v->'nc'->>'folio')||', factura '||(v->'factura'->>'status')||' folio '||(v->'factura'->>'folio');
  execute 'reset role';
  select s.total, s.igtf, s.doc_type, (select name from public.customers where id = s.customer_id) cli, (select stock from public.products where id = p1) st, (select count(*) from public.payments where sale_id = s.id) np,
    (select count(*) from public.stock_moves where ref_id = s.id) nm into x from public.sales s where s.id = s1;
  r := r||' | la venta no cambia: total '||x.total||', IGTF '||x.igtf||', existencia '||x.st::float8||', pagos '||x.np||', movimientos '||x.nm||'; ahora '||x.doc_type||' a '||x.cli;
  r := r||' | documentos: '||(select string_agg(f.doc_type||' '||f.status||' folio '||f.folio||coalesce(' control '||f.control_number,'')
        ||coalesce(' → receptor '||(f.payload->'receptor'->>'nombre'),' → consumidor final')
        ||coalesce(' · ref '||(f.payload->'referencia'->>'tipo')||' '||(f.payload->'referencia'->>'folio'),'')||coalesce(' · reemplaza '||(f.payload->'referencia'->>'reemplaza')||' '||(f.payload->'referencia'->>'folio'),''), ' / ' order by f.created_at, f.voids is not null, f.replaces is not null)
        from public.fiscal_documents f where f.sale_id = s1);
  r := r||' | motivo de la nota de crédito: '||(select f.payload->'totales'->>'motivo' from public.fiscal_documents f where f.sale_id = s1 and f.voids is not null)||'; total '||(select f.payload->'totales'->>'total' from public.fiscal_documents f where f.sale_id = s1 and f.voids is not null);
  execute 'set local role authenticated';

  -- rechazos
  begin perform public.change_to_factura(s1, kv); r := r||' | DOBLE CAMBIO'; exception when others then r := r||' | otra vez al mismo cliente: '||sqlerrm; end;
  begin perform public.change_to_factura(s1, kv2); r := r||' | OTRO CLIENTE'; exception when others then r := r||' | a otro cliente: '||sqlerrm; end;
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',15)))); s2 := (v->>'id')::uuid; perform public.fiscal_send((v->>'fiscal_id')::uuid);
  begin perform public.change_to_factura(s2, kn); r := r||' | SIN DOCUMENTO'; exception when others then r := r||' | cliente sin documento: '||sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ue2,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.change_to_factura(s2, kv2); r := r||' | OTRO CAJERO'; exception when others then r := r||' | cajero con venta ajena: '||sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uc,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.change_to_factura(s2, kv2); r := r||' | OTRO COMERCIO'; exception when others then r := r||' | otro comercio: '||sqlerrm; end;
  -- devolución, otro mes, documento pendiente
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',30)))); s3 := (v->>'id')::uuid; perform public.fiscal_send((v->>'fiscal_id')::uuid);
  perform public.create_credit_note(jsonb_build_object('sale_id',s3,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'reason','Prueba','restock',true,'refund_method','usd'));
  begin perform public.change_to_factura(s3, kv2); r := r||' | CON DEVOLUCIÓN'; exception when others then r := r||' | venta con devolución: '||sqlerrm; end;
  execute 'reset role'; update public.sales set created_at = now() - interval '45 days' where id = s2; execute 'set local role authenticated';
  begin perform public.change_to_factura(s2, kv2); r := r||' | OTRO MES'; exception when others then r := r||' | venta de otro mes: '||regexp_replace(sqlerrm, '\d{2}/\d{2}/\d{4}', '<fecha>'); end;
  execute 'reset role'; update public.companies set fiscal_provider = 'simulador_caida' where id = c; execute 'set local role authenticated';
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',15)))); s4 := (v->>'id')::uuid; perform public.fiscal_send((v->>'fiscal_id')::uuid);
  begin perform public.change_to_factura(s4, kv2); r := r||' | PENDIENTE'; exception when others then r := r||' | original pendiente: '||sqlerrm; end;
  -- documento original rechazado: se reemplaza sin nota de crédito
  execute 'reset role'; update public.companies set fiscal_provider = 'simulador', legal_name = null where id = c; execute 'set local role authenticated';
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',15)))); s5 := (v->>'id')::uuid; perform public.fiscal_send((v->>'fiscal_id')::uuid);
  execute 'reset role'; update public.companies set legal_name = 'CF Bodega C.A.' where id = c; execute 'set local role authenticated';
  v := public.change_to_factura(s5, kv2);
  r := r||' | original rechazado: nota de crédito '||coalesce(v->>'nc','ninguna')||', factura '||(v->'factura'->>'status')||'; documentos: '||(select string_agg(doc_type||' '||status, ', ' order by created_at) from public.fiscal_documents where sale_id = s5);
  -- factura nueva rechazada por el proveedor: se corrige el cliente y se reintenta
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',15)))); s6 := (v->>'id')::uuid; perform public.fiscal_send((v->>'fiscal_id')::uuid);
  v := public.change_to_factura(s6, kr); r := r||' | factura nueva rechazada: '||(v->'factura'->>'status')||' ('||(v->'factura'->>'error')||'), nota de crédito '||(v->'nc'->>'status');
  execute 'reset role'; update public.customers set name = 'Comercial Lara' where id = kr; execute 'set local role authenticated';
  v := public.fiscal_retry((v->'factura'->>'id')::uuid); r := r||' | reintento tras corregir el cliente: '||(v->>'status');
  -- devolución después del cambio: su nota de crédito hace referencia a la factura nueva
  perform public.create_credit_note(jsonb_build_object('sale_id',s1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'reason','Devuelto','restock',true,'refund_method','usd'));
  execute 'reset role'; perform public.fiscal_process(50);
  r := r||' | devolución tras el cambio: referencia '||(select (f.payload->'referencia'->>'tipo')||' folio '||(f.payload->'referencia'->>'folio') from public.fiscal_documents f join public.credit_notes n on n.id = f.credit_note_id where n.sale_id = s1);
  execute 'set local role authenticated';
  -- reporte de documentos: la venta suma una sola vez
  v := public.report_range(now() - interval '1 day', now() + interval '1 day');
  r := r||' | reporte venta '||(select number from public.sales where id = s1)||': '||(select string_agg((e->>'doc_type')||' '||(e->>'status')||' '||(e->>'total')||' '||coalesce(e->>'customer','consumidor final'), ' / ' order by e->>'created_at', e->>'doc_type', e->>'status')
       from jsonb_array_elements(v->'fiscal') e where e->>'origin' = (select number from public.sales where id = s1))
       ||' → suma '||(select sum((e->>'total')::numeric) from jsonb_array_elements(v->'fiscal') e where e->>'origin' = (select number from public.sales where id = s1))
       ||' (venta '||(select total + igtf from public.sales where id = s1)||')';
  execute 'reset role';

  -- Chile: boleta cambiada a factura
  perform set_config('request.jwt.claims', json_build_object('sub',uc,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  v := public.register_sale(jsonb_build_object('rate',1,'items',jsonb_build_array(jsonb_build_object('product_id',p2,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',1190)))); sc := (v->>'id')::uuid; perform public.fiscal_send((v->>'fiscal_id')::uuid);
  begin perform public.change_to_factura(sc, k1); r := r||' | CL SIN GIRO'; exception when others then r := r||' | Chile, cliente sin giro: '||sqlerrm; end;
  v := public.change_to_factura(sc, k2);
  execute 'reset role';
  -- completar datos que faltan (solo campos vacíos: el RUT existente no se cambia)
  perform set_config('request.jwt.claims', json_build_object('sub',uc,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  v := public.register_sale(jsonb_build_object('rate',1,'items',jsonb_build_array(jsonb_build_object('product_id',p2,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',1190)))); sc := (v->>'id')::uuid; perform public.fiscal_send((v->>'fiscal_id')::uuid);
  v := public.change_to_factura(sc, k1, '{"giro":"Comercio","address":"Calle 2 #45","doc":"99.999.999-9"}');
  execute 'reset role';
  r := r||' | completar datos del cliente: factura '||(v->'factura'->>'status')||'; cliente queda con RUT '||(select doc||', giro '||giro||', dirección '||address from public.customers where id = k1);
  sc := (select id from public.sales where company_id = cl order by number limit 1);
  r := r||' | Chile: '||(select string_agg(doc_type||' '||status||' folio '||folio||coalesce(' → '||(payload->'receptor'->>'nombre'),' → consumidor final'), ' / ' order by created_at, voids is not null, replaces is not null) from public.fiscal_documents where sale_id = sc);
  r := r||' | registro: '||(select string_agg(action, ' / ' order by id) from public.audit_log where company_id in (c, cl) and action like 'Cambió el documento%');
  raise exception 'RESULTADO:%', r;
end $$;
