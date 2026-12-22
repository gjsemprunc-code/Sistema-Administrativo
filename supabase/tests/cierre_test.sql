-- Prueba del cierre de caja con diferencia (033, caso QA-008). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); cl uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uv2 uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  p1 uuid; e jsonb; v jsonb; r text := ''; sh uuid;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'Cierre Prueba','CP',100);
  insert into public.companies(id,name,prefix,rate,country,iva) values (cl,'Cierre Chile','CC',1,'CL',19);
  insert into auth.users(id,email) values (ua,'ci1@t.l'),(uv,'ci2@t.l'),(uv2,'ci3@t.l'),(uc,'ci4@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'supervisor','Sonia','t.ci.sup'),(uv,c,'empleado','Víctor','t.ci.v1'),
    (uv2,c,'empleado','Vera','t.ci.v2'),(uc,cl,'empleado','Camila','t.ci.cl');
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1','Harina',500,'{"detal":1000}',false,50) returning id into p1;

  -- vendedor 1: vende $10 en efectivo y cierra
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(20, 0);
  perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',10))));
  e := public.shift_expected((select id from public.shifts where user_id = uv and status = 'abierto'));
  r := r||' | esperado efectivo: '||(e->>'usd');
  begin perform public.close_shift(jsonb_build_object('usd',25,'ves',0)); r := r||' | CERRÓ CON FALTANTE SIN EXPLICAR'; exception when others then r := r||' | faltante de $5 sin explicación: '||sqlerrm; end;
  begin perform public.close_shift(jsonb_build_object('usd',25,'ves',0,'nota','  ok ')); r := r||' | ACEPTÓ EXPLICACIÓN CORTA'; exception when others then r := r||' | explicación muy corta: rechazada'; end;
  v := public.close_shift(jsonb_build_object('usd',25,'ves',0,'nota','Se dio vuelto de más a un cliente'));
  r := r||' | con explicación: cerrado, diferencias "'||(v->>'diffs')||'", nota guardada: '||(select note from public.shifts where user_id = uv);

  -- vendedor 2: cuadra exacto, no se pide explicación
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uv2,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0, 100);
  v := public.close_shift(jsonb_build_object('usd',0,'ves',100));
  r := r||' | caja que cuadra: cierra sin explicación, diferencias "'||(v->>'diffs')||'", nota '||coalesce((select note from public.shifts where user_id = uv2), 'vacía');
  -- diferencia en bolívares en el cierre forzado del supervisor
  perform public.open_shift(0, 100); sh := (select id from public.shifts where user_id = uv2 and status = 'abierto');
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.force_close_shift(sh, jsonb_build_object('usd',0,'ves',90)); r := r||' | FORZÓ SIN EXPLICAR'; exception when others then r := r||' | cierre forzado con diferencia en Bs: '||sqlerrm; end;
  v := public.force_close_shift(sh, jsonb_build_object('usd',0,'ves',90,'nota','La vendedora se fue sin cerrar; faltan Bs 10'));
  r := r||' | forzado con explicación: '||(select note from public.shifts where id = sh);

  -- Chile: redondeo hasta $9 no es diferencia; $20 sí
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uc,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(10000, 0);
  v := public.close_shift(jsonb_build_object('usd',9995));
  r := r||' | Chile, $5 de redondeo: cierra sin explicación ('||coalesce(nullif(v->>'diffs',''),'sin diferencias')||')';
  perform public.open_shift(10000, 0);
  begin perform public.close_shift(jsonb_build_object('usd',9980)); r := r||' | CHILE CERRÓ SIN EXPLICAR'; exception when others then r := r||' | Chile, faltan $20: '||sqlerrm; end;

  execute 'reset role';
  r := r||' | registro de actividad con la explicación: '||(select count(*) from public.audit_log where company_id = c and action like 'Cerró%explicación: %');
  raise exception 'RESULTADO:%', r;
end $$;
