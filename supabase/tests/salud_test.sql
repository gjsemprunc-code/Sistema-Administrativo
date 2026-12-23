-- Prueba de la salud del sistema para el super admin (041). Usa el super admin de la semilla de prueba:
-- solo corre en la base temporal local o de CI, nunca en producción. Termina con un error intencional para deshacer todo.
do $$
declare sup uuid := (select id from public.profiles where role = 'super' limit 1);
  c uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  r text := ''; j jsonb;
begin
  delete from public.client_errors;
  insert into public.companies(id,name,prefix,rate) values (c,'SL Uno','SL',100),(c2,'SL Dos','SD',100);
  insert into auth.users(id,email) values (ua,'sl1@t.l'),(ub,'sl2@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Ana','t.sl.a'),(ub,c2,'admin','Beto','t.sl.b');
  -- el mismo error en dos comercios, otro en uno solo y uno viejo (fuera de las 24 horas)
  insert into public.client_errors(company_id,user_id,fingerprint,message,route,app_version,count,last_at) values
    (c,ua,'f1','Falla al cobrar','vender','abc1234',3,now() - interval '2 hours'),
    (c2,ub,'f1','Falla al cobrar','vender','abc1234',2,now() - interval '1 hour'),
    (c,ua,'f2','Falla en reportes','reportes','abc1234',1,now() - interval '10 minutes'),
    (c,ua,'f3','Error viejo','caja','old0000',9,now() - interval '3 days');

  -- super sin verificación en dos pasos: rechazado
  perform set_config('request.jwt.claims', json_build_object('sub',sup,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.platform_health(); r := 'SUPER SIN 2 PASOS VIO'; exception when others then r := 'super sin dos pasos: '||sqlerrm; end;

  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',sup,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  j := public.platform_health();
  r := r||' | errores 24h: '||(j->>'errors_24h')||' | grupos: '||(select string_agg((e->>'message')||' ×'||(e->>'count')||' en '||coalesce(e->>'company', (e->>'companies')||' comercios')||', '||(e->>'users')||' usuarios', ' / ' order by e->>'last_at' desc) from jsonb_array_elements(j->'errors') e);
  r := r||' | fiscal atrasados '||(j->>'fiscal_late')||', rechazados '||(j->>'fiscal_rejected_24h');
  r := r||' | tareas: '||(select string_agg((e->>'job')||' fallas '||(e->>'failed_24h'), ', ' order by e->>'job') from jsonb_array_elements(j->'jobs') e);
  r := r||' | super lee la tabla: '||(select count(*) from public.client_errors);
  -- el super también registra sus propios errores (sin comercio)
  perform public.log_client_error('Falla en el panel', null, 'sa-panel', null, null);
  execute 'reset role';
  r := r||' | error del super sin comercio: '||(select count(*) from public.client_errors where user_id = sup and company_id is null);
  raise exception 'RESULTADO:%', r;
end $$;
