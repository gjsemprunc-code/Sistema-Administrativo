-- Prueba del bloqueo en el servidor de Gastos. Termina con un error intencional para deshacer todo.
do $$
declare ca uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); r text := ''; n int; j jsonb;
begin
  insert into public.companies(id,name,prefix,rate) values (ca,'Comercio A','CA',100);
  insert into auth.users(id,email) values (ua,'g1@t.l'),(ue,'g2@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,ca,'admin','Admin A','t.g.a'),(ue,ca,'empleado','Vend A','t.g.e');
  insert into public.expenses(company_id,user_id,kind,category,method,amount_native,usd,description) values (ca,ua,'gasto','Alquiler','usd',100,10000,'Local'),(ca,ue,'retiro','Otros','usd',5,500,'Retiro');

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.expenses; r := r||' | habilitado: admin ve gastos '||n;
  perform public.register_expense('{"kind":"gasto","category":"Otros","method":"usd","amount_native":1,"description":"Prueba","from_shift":false}'); r := r||', registra gasto: OK';
  j := public.report_range(now() - interval '1 day', now() + interval '1 day'); r := r||', reporte con '||jsonb_array_length(j->'expenses')||' gastos, bloqueado='||(j->>'expenses_blocked');
  execute 'reset role';

  update public.profiles set menus = '["inicio","reportes","caja"]' where id = ua;
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.expenses; r := r||' | bloqueado: admin ve '||n||' (solo los suyos)';
  begin perform public.register_expense('{"kind":"gasto","category":"Otros","method":"usd","amount_native":1,"description":"Prueba","from_shift":false}'); r := r||' | REGISTRÓ GASTO BLOQUEADO'; exception when others then r := r||' | no registra gastos del comercio: OK'; end;
  begin perform public.register_expense('{"kind":"retiro","category":"Otros","method":"usd","amount_native":1,"description":"Retiro","from_shift":true}'); r := r||' | retiro de turno: permitido'; exception when others then r := r||' | retiro de turno: '||sqlerrm; end;
  j := public.report_range(now() - interval '1 day', now() + interval '1 day'); r := r||' | reporte con '||jsonb_array_length(j->'expenses')||' gastos, bloqueado='||(j->>'expenses_blocked');
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.expenses; r := r||' | vendedor ve sus retiros: '||n;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
