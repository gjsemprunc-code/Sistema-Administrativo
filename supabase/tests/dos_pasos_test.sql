-- Prueba de la verificación en dos pasos en el servidor. Termina con un error intencional para deshacer todo.
do $$
declare ca uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); us uuid := gen_random_uuid(); r text := ''; n int;
  claims text;
begin
  insert into public.companies(id,name,prefix) values (ca,'Comercio A','CA');
  insert into auth.users(id,email) values (ua,'m1@t.l'),(ub,'m2@t.l'),(us,'m3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,ca,'admin','Admin Con Codigo','t.m2.a'),(ub,ca,'admin','Admin Sin Codigo','t.m2.b'),(us,null,'super','Super','t.m2.s');
  insert into public.products(company_id,code,name,prices) values (ca,'1','Producto','{"detal":100}');
  insert into auth.mfa_factors(id,user_id,friendly_name,factor_type,status,created_at,updated_at) values (gen_random_uuid(),ua,'tel','totp','verified',now(),now()),(gen_random_uuid(),us,'tel','totp','verified',now(),now());

  -- administrador con verificación activa, sesión solo con contraseña (aal1)
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.products; r := r||' | admin con código, sin ponerlo: ve productos '||n;
  r := r||', whoami responde (para pedir el código): '||(public.whoami() is not null)::text;
  begin perform public.set_rate(500); r := r||' | CAMBIÓ LA TASA SIN CÓDIGO'; exception when others then r := r||' | sin código no cambia nada: OK'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.products; r := r||' | con el código: ve productos '||n;
  execute 'reset role';
  -- administrador sin verificación activa: entra normal con contraseña
  perform set_config('request.jwt.claims', json_build_object('sub',ub,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.products; r := r||' | admin sin verificación activa: ve productos '||n;
  execute 'reset role';
  -- super admin
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.companies; r := r||' | super sin código: ve comercios '||n;
  begin perform public.create_company('{"name":"Hack","admin_name":"X Y","admin_username":"hack.adm"}'); r := r||' | SUPER SIN CÓDIGO CREÓ COMERCIO'; exception when others then r := r||' | super sin código no crea comercios: OK'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.companies where id = ca; r := r||' | super con código: ve el comercio '||n;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
