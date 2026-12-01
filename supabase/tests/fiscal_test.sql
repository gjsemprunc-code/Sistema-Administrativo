-- Prueba de documentos fiscales con el simulador. Termina con un error intencional para deshacer todo.
do $$
declare cl uuid := gen_random_uuid(); ve uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  p1 uuid; p2 uuid; k1 uuid; k2 uuid; k3 uuid; r text := ''; v jsonb; d record; sid uuid;
begin
  insert into public.companies(id,name,prefix,rate) values (cl,'Almacén Santiago','AS',930),(ve,'Bodega Caracas','BC',930);
  insert into auth.users(id,email) values (ua,'f1@t.l'),(ue,'f2@t.l'),(uv,'f3@t.l'),(us,'f4@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,cl,'admin','Admin CL','t.fi.a'),(ue,cl,'empleado','Vend CL','t.fi.e'),(uv,ve,'empleado','Vend VE','t.fi.v'),(us,null,'super','Super','t.fi.s');
  insert into public.products(company_id,code,name,prices,taxable,stock) values (cl,'1','Pan','{"detal":1091597}',true,50) returning id into p1;
  update public.products set prices = '{"detal":1091597}' where id = p1;
  insert into public.products(company_id,code,name,prices,taxable,stock) values (ve,'1','Harina','{"detal":120}',true,50) returning id into p2;
  insert into public.customers(company_id,name,doc) values (cl,'Cliente sin giro','11.111.111-1') returning id into k1;
  insert into public.customers(company_id,name,doc,giro,address,comuna) values (cl,'Constructora Andes SpA','76.086.428-5','Construcción','Av. Siempre Viva 123','Ñuñoa') returning id into k2;
  insert into public.customers(company_id,name,doc,giro,address) values (cl,'Empresa RECHAZO Ltda','76.086.428-5x','Comercio','Calle 1') returning id into k3;

  -- sin emisión activa: la venta queda como nota y no nace documento
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.update_company(cl, '{"country":"CL"}');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  v := public.register_sale(jsonb_build_object('rate',1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',12990))));
  r := r||' | sin emisión activa: tipo '||coalesce(v->>'doc_type','∅')||', documento '||coalesce(v->>'fiscal_id','ninguno');
  execute 'reset role';

  -- el super activa el simulador; faltan datos fiscales del comercio → rechazo
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.update_company(cl, '{"fiscal_provider":"simulador","rif":"76.123.456-0"}');
  perform public.update_company(ve, '{"fiscal_provider":"simulador","rif":"J-12345678-9"}');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  v := public.register_sale(jsonb_build_object('rate',1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',12990))));
  v := public.fiscal_send(coalesce(v->>'fiscal_id','∅')::uuid); r := r||' | boleta sin datos fiscales del comercio: '||coalesce(v->>'status','∅')||' ('||coalesce(v->>'error','∅')||')';
  begin perform public.register_sale(jsonb_build_object('rate',1,'doc_type','factura','items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',12990)))); r := r||' | FACTURA SIN CLIENTE'; exception when others then r := r||' | factura sin cliente rechazada: OK'; end;
  begin perform public.register_sale(jsonb_build_object('rate',1,'doc_type','factura','customer_id',k1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',12990)))); r := r||' | FACTURA SIN GIRO'; exception when others then r := r||' | factura sin giro ni dirección rechazada: OK'; end;
  execute 'reset role';

  -- el administrador completa los datos fiscales y reintenta
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.update_settings('{"legal_name":"Almacén Santiago SpA","giro":"Venta al por menor","comuna":"Santiago"}'); perform public.open_shift(0,0);
  select id into sid from public.fiscal_documents where company_id = cl and status = 'rechazado' limit 1;
  v := public.fiscal_retry(sid); r := r||' | reintento tras completar datos: '||coalesce(v->>'status','∅')||', folio '||coalesce(v->>'folio','∅');
  v := public.register_sale(jsonb_build_object('rate',1,'doc_type','factura','customer_id',k2,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','pm','amount_native',25980))));
  sid := coalesce(v->>'id','∅')::uuid; v := public.fiscal_send(coalesce(v->>'fiscal_id','∅')::uuid); r := r||' | factura a Constructora Andes: '||coalesce(v->>'status','∅')||', folio '||coalesce(v->>'folio','∅');
  perform public.create_credit_note(jsonb_build_object('sale_id',sid,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'reason','Devolución de prueba','restock',true,'refund_method','pm'));
  execute 'reset role';
  perform public.fiscal_process(10);
  select f.status, f.folio, f.payload->'referencia'->>'tipo' ref into d from public.fiscal_documents f join public.credit_notes n on n.id = f.credit_note_id where n.sale_id = sid;
  r := r||' | nota de crédito: '||coalesce(d.status,'∅')||', folio '||coalesce(d.folio::text,'∅')||', referencia a '||coalesce(d.ref,'∅');
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.register_sale(jsonb_build_object('rate',1,'doc_type','factura','customer_id',k3,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',12990)))); r := r||' | RUT INVÁLIDO ACEPTADO'; exception when others then r := r||' | RUT inválido en factura rechazado: OK'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p2,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',1.39))));
  r := r||' | Venezuela: tipo '||coalesce(v->>'doc_type','∅');
  v := public.fiscal_send(coalesce(v->>'fiscal_id','∅')::uuid); r := r||' sin razón social: '||coalesce(v->>'status','∅');
  r := r||' | vendedor de Venezuela ve documentos de Chile: '||(select count(*) from public.fiscal_documents where company_id = cl);
  execute 'reset role';
  update public.companies set legal_name = 'Bodega Caracas C.A.' where id = ve; update public.fiscal_documents set status = 'pendiente' where company_id = ve;
  perform public.fiscal_process(10);
  r := r||' | Venezuela con razón social (tarea programada): '||coalesce((select status||', número de control '||coalesce(control_number,'∅')||coalesce(' · '||error,'') from public.fiscal_documents where company_id = ve order by created_at desc limit 1),'sin documento');
  raise exception 'RESULTADO:%', r;
end $$;
