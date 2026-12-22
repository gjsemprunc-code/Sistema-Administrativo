-- Prueba de comercio en Chile. Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); us uuid := gen_random_uuid(); p1 uuid; p2 uuid; r text := ''; v jsonb; s record;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'Almacén Santiago','AS',930);
  insert into auth.users(id,email) values (ua,'cl1@t.l'),(ue,'cl2@t.l'),(us,'cl3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin CL','t.cl.a'),(ue,c,'empleado','Vend CL','t.cl.e'),(us,null,'super','Super','t.cl.s');
  -- precios netos guardados (el sistema convierte desde el precio con IVA): $12.990 con IVA → neto 10.915,97
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'1','Pan amasado kg',500000,'{"detal":1091597}',true,50) returning id into p1;
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'2','Huevos docena',200000,'{"detal":349000}',false,50) returning id into p2;

  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.update_company(c, '{"country":"CL"}'); select country, rate, iva, igtf, rate_auto into s from public.companies where id = c;
  r := r||' | al pasar a Chile: país '||s.country||', tasa '||s.rate||', IVA '||s.iva||', IGTF '||s.igtf||', tasa automática '||s.rate_auto;
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.set_rate(900); r := r||' | CAMBIÓ LA TASA EN CHILE'; exception when others then r := r||' | en Chile no se usa tasa: OK'; end;
  perform public.update_settings('{"igtf":true}'); r := r||' | IGTF sigue en '||(select igtf from public.companies where id=c);
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.open_shift(20000, 0);
  begin perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','ves','amount_native',13000)))); r := r||' | ACEPTÓ BOLÍVARES'; exception when others then r := r||' | bolívares rechazados: OK'; end;
  v := public.register_sale(jsonb_build_object('rate',1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',15000))));
  r := r||' | pan $12.990 con IVA: neto '||(v->>'subtotal')||' + IVA '||(v->>'iva')||' = total '||(v->>'total')||' (esperado 1299000), IGTF '||(v->>'igtf')||', vuelto '||(v->>'change');
  v := public.register_sale(jsonb_build_object('rate',1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',3),jsonb_build_object('product_id',p2,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','pm','amount_native',42460))));
  r := r||' | 3 panes + huevos exentos por transferencia sin referencia: total '||(v->>'total')||' (pesos enteros: '||((v->>'total')::bigint % 100 = 0)::text||')';
  v := public.register_sale(jsonb_build_object('rate',1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1,'discount',5)),'payments',jsonb_build_array(jsonb_build_object('method','pos','amount_native',12341))));
  r := r||' | con descuento 5 % y tarjeta: total '||(v->>'total')||' (pesos enteros: '||((v->>'total')::bigint % 100 = 0)::text||')';
  select expected into v from public.shifts where user_id = ue and status = 'abierto'; v := public.shift_expected((select id from public.shifts where user_id = ue and status='abierto')); r := r||' | caja esperada: '||(v - 'metodos')::text||', por método: '||(select string_agg(x.value, ', ' order by x.value::numeric) from jsonb_each_text(v->'metodos') x);
  execute 'reset role';

  perform public._apply_rate(950); r := r||' | la tasa BCV no toca a Chile: '||(select rate from public.companies where id=c);
  raise exception 'RESULTADO:%', r;
end $$;
