-- Prueba del IGTF configurable. Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); p1 uuid; r text := ''; v jsonb; g bigint;
begin
  insert into public.companies(id,name,prefix,rate,igtf) values (c,'Bodega IGTF','BI',100,true);
  insert into auth.users(id,email) values (ua,'ig1@t.l'),(uv,'ig2@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.ig.a'),(uv,c,'empleado','Vende','t.ig.v');
  insert into public.products(company_id,code,name,prices,taxable,stock) values (c,'1','Aceite','{"detal":1000}',false,50) returning id into p1;
  select igtf_rate into g from public.companies where id = c; r := r||' | por defecto: '||g||' %';

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',20))));
  select igtf into g from public.sales where number = v->>'number' and company_id = c; r := r||' | $10 pagado con billete de $20 al 3 %: IGTF '||g||' (esperado 30)';
  perform public.update_settings('{"igtf_rate": 2}');
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',20))));
  select igtf into g from public.sales where number = v->>'number' and company_id = c; r := r||' | al 2 %: IGTF '||g||' (esperado 20)';
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',10.2))));
  select igtf, total into g from public.sales where number = v->>'number' and company_id = c; r := r||' | pago exacto $10,20 al 2 %: IGTF '||g||' (esperado 20)';
  begin perform public.update_settings('{"igtf_rate": 15}'); r := r||' | 15 % ACEPTADO'; exception when check_violation then r := r||' | 15 % rechazado: OK'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.update_settings('{"igtf_rate": 0}'); r := r||' | VENDEDOR CAMBIÓ EL IGTF'; exception when others then r := r||' | vendedor no lo cambia: OK'; end;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
