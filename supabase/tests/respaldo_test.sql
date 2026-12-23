-- Prueba del respaldo descargable del comercio (043). No usa el super admin. Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  p1 uuid; k1 uuid; r text := ''; v jsonb; b jsonb; d0 timestamptz := date_trunc('day', now()) - interval '1 day'; d1 timestamptz := date_trunc('day', now()) + interval '1 day';
begin
  insert into public.companies(id,name,prefix,rate,rif,legal_name) values (c,'Respaldo Uno','RU',100,'J-12345678-9','Respaldo Uno C.A.'),(c2,'Respaldo Dos','RD',100,'J-98765432-1','Respaldo Dos C.A.');
  insert into auth.users(id,email) values (ua,'rp1@t.l'),(us,'rp2@t.l'),(uv,'rp3@t.l'),(uo,'rp4@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin Uno','t.rp.a'),(us,c,'supervisor','Sup Uno','t.rp.s'),(uv,c,'empleado','Vera','t.rp.v'),(uo,c2,'admin','Admin Dos','t.rp.o');
  insert into public.products(company_id,code,name,prices,taxable,stock) values (c,'H1','Harina','{"detal":1000}',true,0) returning id into p1;
  insert into public.products(company_id,code,name,prices,taxable,stock) values (c2,'X1','Producto ajeno','{"detal":500}',true,0);
  insert into public.customers(company_id,name,doc) values (c,'Cliente Uno','V-11111111') returning id into k1;
  insert into public.customers(company_id,name,doc) values (c2,'Cliente ajeno','V-22222222');

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.adjust_stock(p1,'set',20,'inicial',null);
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('customer_id',k1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',23.20))));
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',11.60))));

  -- el administrador descarga el respaldo
  b := public.company_backup(d0, d1);
  r := 'comercio: '||(b->'comercio'->>'nombre')||', '||(b->'comercio'->>'razon_social');
  r := r||' | productos: '||jsonb_array_length(b->'productos')||' ('||(b->'productos'->0->>'nombre')||', existencia '||(b->'productos'->0->>'existencia_total')||')';
  r := r||' | existencias: '||jsonb_array_length(b->'existencias')||' ('||(b->'existencias'->0->>'bodega')||' '||(b->'existencias'->0->>'cantidad')||')';
  r := r||' | clientes: '||jsonb_array_length(b->'clientes')||' ('||(b->'clientes'->0->>'nombre')||')';
  r := r||' | ventas: '||jsonb_array_length(b->'ventas')||', total '||(select sum((x->>'total')::int) from jsonb_array_elements(b->'ventas') x)||', clientes '||(select string_agg(coalesce(x->>'cliente','sin cliente'), ',' order by x->>'cliente') from jsonb_array_elements(b->'ventas') x)||', vendedor '||(b->'ventas'->0->>'vendedor');
  r := r||' | detalle: '||jsonb_array_length(b->'detalle_ventas')||' líneas, '||(select sum((x->>'cantidad')::numeric) from jsonb_array_elements(b->'detalle_ventas') x)||' unidades';
  r := r||' | pagos: '||jsonb_array_length(b->'pagos')||' ('||(b->'pagos'->0->>'medio')||')';
  r := r||' | hojas: '||(select string_agg(k, ',' order by k) from jsonb_object_keys(b) k);
  -- otro período: sin ventas
  b := public.company_backup(d0 - interval '30 days', d0 - interval '20 days'); r := r||' | otro período: ventas '||jsonb_array_length(b->'ventas')||', productos '||jsonb_array_length(b->'productos');
  -- períodos no válidos
  begin perform public.company_backup(d1, d0); r := r||' | ACEPTÓ PERÍODO AL REVÉS'; exception when others then r := r||' | al revés: '||sqlerrm; end;
  begin perform public.company_backup(d0 - interval '400 days', d1); r := r||' | ACEPTÓ MÁS DE UN AÑO'; exception when others then r := r||' | más de un año: '||sqlerrm; end;
  begin perform public.company_backup(null, d1); r := r||' | ACEPTÓ NULO'; exception when others then r := r||' | sin fecha: '||sqlerrm; end;
  execute 'reset role';
  r := r||' | registro de actividad: '||(select string_agg(regexp_replace(action, '\d\d/\d\d/\d{4}', 'dd/mm/aaaa', 'g')||' ventas '||(changes->>'ventas'), ' / ' order by (changes->>'ventas')::int desc) from public.audit_log where company_id = c and entity = 'exportacion');

  -- el otro comercio solo ve lo suyo
  perform set_config('request.jwt.claims', json_build_object('sub',uo,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  b := public.company_backup(d0, d1);
  r := r||' | otro comercio: '||(b->'comercio'->>'nombre')||', productos '||(select string_agg(x->>'nombre', ',') from jsonb_array_elements(b->'productos') x)||', clientes '||(select string_agg(x->>'nombre', ',') from jsonb_array_elements(b->'clientes') x)||', ventas '||jsonb_array_length(b->'ventas');
  execute 'reset role';
  -- supervisor, vendedora, sin sesión y anónimo: no
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.company_backup(d0, d1); r := r||' | SUPERVISOR DESCARGÓ'; exception when others then r := r||' | supervisor: '||sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.company_backup(d0, d1); r := r||' | VENDEDORA DESCARGÓ'; exception when others then r := r||' | vendedora: '||sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',gen_random_uuid(),'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.company_backup(d0, d1); r := r||' | SIN PERFIL DESCARGÓ'; exception when others then r := r||' | sin perfil: '||sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '{"role":"anon"}', true); execute 'set local role anon';
  begin perform public.company_backup(d0, d1); r := r||' | ANÓNIMO DESCARGÓ'; exception when others then r := r||' | anónimo: '||sqlstate; end;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
