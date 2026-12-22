-- Prueba de ventas que llegan con atraso (028). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); p1 uuid; r text := ''; v jsonb; s public.sales;
  sale jsonb := jsonb_build_array(jsonb_build_object('method','usd','amount_native',20));
begin
  insert into public.companies(id,name,prefix,rate) values (c,'Bodega Atraso','AT',100);
  insert into auth.users(id,email) values (ua,'at1@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.at.a');
  insert into public.products(company_id,code,name,prices,taxable,stock) values (c,'1','Aceite','{"detal":1000}',false,50) returning id into p1;
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);

  v := public.register_sale(jsonb_build_object('client_ref', gen_random_uuid(), 'items', jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)), 'payments', sale));
  select * into s from public.sales where number = v->>'number' and company_id = c;
  r := r||' | venta en línea: atraso '||s.delay_hours||' h, llegada registrada: '||(s.received_at is not null);

  v := public.register_sale(jsonb_build_object('client_ref', gen_random_uuid(), 'created_at', now() - interval '30 hours', 'items', jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)), 'payments', sale));
  select * into s from public.sales where number = v->>'number' and company_id = c;
  r := r||' | venta sin conexión de hace 30 h: atraso '||s.delay_hours||' h, fecha de la venta conservada: '||(s.created_at < now() - interval '29 hours');

  v := public.register_sale(jsonb_build_object('client_ref', gen_random_uuid(), 'created_at', now() - interval '13 hours', 'items', jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)), 'payments', sale));
  r := r||' | el administrador cuenta (≥24 h, 7 días): '||(select count(*) from public.sales where company_id = c and delay_hours >= 24 and received_at > now() - interval '7 days')
        ||', ≥12 h: '||(select count(*) from public.sales where company_id = c and delay_hours >= 12);

  begin
    v := public.register_sale(jsonb_build_object('client_ref', gen_random_uuid(), 'created_at', now() - interval '8 days', 'items', jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)), 'payments', sale));
    r := r||' | VENTA DE HACE 8 DÍAS ACEPTADA';
  exception when others then r := r||' | venta de hace 8 días rechazada: '||sqlerrm; end;

  begin update public.sales set received_at = now() - interval '9 days' where company_id = c; r := r||' | ADMIN CAMBIÓ received_at';
  exception when others then r := r||' | la llegada no se puede editar desde la aplicación: OK'; end;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
