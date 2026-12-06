-- Prueba de delete_products. Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  p1 uuid; p2 uuid; p3 uuid; px uuid; r text := ''; v jsonb; n int;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'Bodega Borrar','BB',100),(c2,'Otra','OT',100);
  insert into auth.users(id,email) values (ua,'del1@t.l'),(uv,'del2@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.del.a'),(uv,c,'empleado','Vende','t.del.v');
  insert into public.products(company_id,code,name,prices,stock) values (c,'1','Nuevo sin ventas','{"detal":1000}',0) returning id into p1;
  insert into public.products(company_id,code,name,prices,stock) values (c,'2','Vendido','{"detal":1000}',50) returning id into p2;
  insert into public.products(company_id,code,name,prices,stock,image_path) values (c,'3','Con foto',('{"detal":500}')::jsonb,0,c::text||'/x.png') returning id into p3;
  insert into public.products(company_id,code,name,prices,stock) values (c2,'1','De otra empresa','{"detal":1000}',0) returning id into px;

  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.delete_products(array[p1]); r := r||' | VENDEDOR BORRÓ'; exception when others then r := r||' | vendedor no puede: OK'; end;
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.adjust_stock(p1,'in',5,'Existencia inicial');
  perform public.open_shift(0,0);
  perform public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p2,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',20))));
  v := public.delete_products(array[p1,p2,p3,px]);
  r := r||' | resultado '||v::text||' (esperado deleted 2, deactivated 1, 1 foto)';
  execute 'reset role';
  select count(*) into n from public.products where id in (p1,p3); r := r||' | borrados quedan: '||n||' (esperado 0)';
  select count(*) into n from public.stock_moves where product_id = p1; r := r||' | movimientos del borrado: '||n||' (esperado 0)';
  select count(*) into n from public.products where id = p2 and not active; r := r||' | vendido desactivado: '||n||' (esperado 1)';
  select count(*) into n from public.products where id = px; r := r||' | otra empresa intacto: '||n||' (esperado 1)';
  select count(*) into n from public.audit_log where company_id = c and action like 'Eliminó 2%'; r := r||' | auditoría: '||n||' (esperado 1)';
  raise exception 'RESULTADO:%', r;
end $$;
