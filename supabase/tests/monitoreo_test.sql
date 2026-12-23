-- Prueba del registro de errores de la aplicación (041). No usa el super admin.
-- Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  r text := ''; ok boolean; n int; t int := 0; f int := 0; x record;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'MN Prueba','MN',100),(c2,'MN Otro','MO',100);
  insert into auth.users(id,email) values (ua,'mn1@t.l'),(ue,'mn2@t.l'),(ub,'mn3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.mn.adm'),(ue,c,'empleado','Elsa','t.mn.emp'),(ub,c2,'admin','Otro','t.mn.otro');

  -- la vendedora registra un error con datos personales en el texto
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  ok := public.log_client_error('No se pudo leer total del cliente ana.perez@correo.cl RUT 12.345.678-9', E'TypeError: x\n    at Cobrar (index-abc.js:1:200)', 'vender', 'abc1234', 'Mozilla/5.0');
  r := 'primero: '||ok;
  ok := public.log_client_error('No se pudo leer total del cliente ana.perez@correo.cl RUT 12.345.678-9', E'TypeError: x\n    at Cobrar (index-abc.js:1:200)', 'vender', 'abc1234', 'Mozilla/5.0');
  r := r||' | repetido: '||ok;
  ok := public.log_client_error(repeat('x', 600), repeat('y', 3000), repeat('z', 100), repeat('v', 50), repeat('a', 300));
  r := r||' | largo: '||ok;
  -- no puede leer ni escribir la tabla directamente
  r := r||' | ve filas: '||(select count(*) from public.client_errors);
  begin insert into public.client_errors(fingerprint,message) values ('a','b'); r := r||' | INSERTÓ'; exception when others then r := r||' | insertar: '||sqlstate; end;
  begin update public.client_errors set count = 0; r := r||' | actualizar sin efecto'; exception when others then r := r||' | actualizar: '||sqlstate; end;
  -- salud del sistema: solo super
  begin perform public.platform_health(); r := r||' | VENDEDORA VIO SALUD'; exception when others then r := r||' | salud vendedora: '||sqlerrm; end;
  -- tope de 20 por hora: ya usó 3; 25 errores distintos más
  for i in 1..25 loop ok := public.log_client_error('Error '||chr(64+i)); if ok then t := t + 1; else f := f + 1; end if; end loop;
  r := r||' | tope: aceptados '||t||', descartados '||f;

  -- el administrador de comercio tampoco ve la salud ni los errores
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.platform_health(); r := r||' | ADMIN VIO SALUD'; exception when others then r := r||' | salud admin: '||sqlerrm; end;
  r := r||' | admin ve filas: '||(select count(*) from public.client_errors);
  -- otro comercio: su error queda con su comercio
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ub,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  ok := public.log_client_error('Falla en reportes', null, 'reportes', null, null);
  -- sin sesión y anónimo
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',gen_random_uuid(),'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.log_client_error('x'); r := r||' | SIN PERFIL REGISTRÓ'; exception when others then r := r||' | sin perfil: '||sqlerrm; end;
  execute 'reset role'; perform set_config('request.jwt.claims', '{"role":"anon"}', true); execute 'set local role anon';
  begin perform public.log_client_error('x'); r := r||' | ANÓNIMO REGISTRÓ'; exception when others then r := r||' | anónimo: '||sqlstate; end;
  begin perform count(*) from public.client_errors; r := r||' | ANÓNIMO LEYÓ'; exception when others then r := r||' | anónimo lee: '||sqlstate; end;

  -- lo que quedó guardado
  execute 'reset role';
  select * into x from public.client_errors where user_id = ue order by id limit 1;
  r := r||' | guardado: "'||x.message||'" ×'||x.count||', pantalla '||x.route||', versión '||x.app_version||', comercio propio '||(x.company_id = c)||', traza "'||replace(x.stack, E'\n', ' / ')||'"';
  select * into x from public.client_errors where user_id = ue order by id offset 1 limit 1;
  r := r||' | largo: mensaje '||length(x.message)||', traza '||length(x.stack)||', pantalla '||length(x.route)||', versión '||length(x.app_version)||', navegador '||length(x.user_agent);
  r := r||' | filas vendedora: '||(select count(*) from public.client_errors where user_id = ue)||', suma '||(select sum(count) from public.client_errors where user_id = ue);
  r := r||' | otro comercio: '||(select count(*) from public.client_errors where company_id = c2 and user_id = ub and route = 'reportes');
  -- limpieza diaria programada
  r := r||' | limpieza: '||(select schedule||' '||(command like '%90 days%') from cron.job where jobname = 'limpiar-errores');
  raise exception 'RESULTADO:%', r;
end $$;
