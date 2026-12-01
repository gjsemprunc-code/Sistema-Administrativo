-- Prueba de contingencia de documentos fiscales. Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); p1 uuid; r text := ''; v jsonb; fid uuid; d record;
begin
  insert into public.companies(id,name,prefix,rate,rif,legal_name) values (c,'Bodega Caracas','BC',930,'J-12345678-9','Bodega Caracas C.A.');
  insert into auth.users(id,email) values (ua,'fc1@t.l'),(us,'fc2@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin VE','t.fc.a'),(us,null,'super','Super','t.fc.s');
  insert into public.products(company_id,code,name,prices,taxable,stock) values (c,'1','Harina','{"detal":120}',true,50) returning id into p1;
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.update_company(c, '{"fiscal_provider":"simulador_caida"}');
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',1.39))));
  fid := (v->>'fiscal_id')::uuid; r := r||' | la venta se registra igual: '||(v->>'number');
  v := public.fiscal_send(fid); r := r||' | proveedor caído: '||(v->>'status')||' ('||coalesce(v->>'error','')||')';
  execute 'reset role';
  select attempts, next_try_at > now() espera into d from public.fiscal_documents where id = fid; r := r||' | intentos '||d.attempts||', próximo intento programado: '||d.espera;
  perform public.fiscal_process(10); select attempts into d from public.fiscal_documents where id = fid; r := r||' | la tarea respeta la espera (intentos sigue en '||d.attempts||')';
  update public.fiscal_documents set next_try_at = now() where id = fid; perform public.fiscal_process(10);
  select attempts, round(extract(epoch from next_try_at - now()) / 60) mins into d from public.fiscal_documents where id = fid; r := r||' | 2.º intento fallido: espera ~'||d.mins||' min';
  -- vuelve el proveedor: la tarea lo emite sola
  update public.companies set fiscal_provider = 'simulador' where id = c; update public.fiscal_documents set next_try_at = now() where id = fid; perform public.fiscal_process(10);
  select status, control_number, attempts into d from public.fiscal_documents where id = fid; r := r||' | vuelve el proveedor: '||d.status||', control '||d.control_number||', intentos '||d.attempts;

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  v := public.report_range(now() - interval '1 day', now() + interval '1 day'); r := r||' | reporte trae '||jsonb_array_length(v->'fiscal')||' documento(s), estado '||(v->'fiscal'->0->>'status');
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
