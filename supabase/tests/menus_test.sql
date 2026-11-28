-- Prueba del menú habilitado por comercio. Termina con un error intencional para deshacer todo.
do $$
declare ca uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); r text := ''; m jsonb;
begin
  insert into public.companies(id,name,prefix) values (ca,'Comercio A','CA');
  insert into auth.users(id,email) values (ua,'ma@t.local'),(us,'ms@t.local');
  insert into public.profiles(id,company_id,role,name,username) values (ua,ca,'admin','Admin A','t.m.a'),(us,null,'super','Super','t.m.s');
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.set_company_menus(ca, '{"admin":["vender"],"empleado":["vender"]}'); r := r||' | ADMIN CAMBIÓ SU MENÚ'; exception when others then r := r||' | admin no cambia el menú: OK'; end;
  begin update public.companies set menus = '{"admin":["vender"]}' where id = ca; r := r||' | update directo: '||(select coalesce(menus::text,'sin cambio') from public.companies where id=ca); exception when others then r := r||' | admin no edita companies directo: OK'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.set_company_menus(ca, '{"admin":["inicio","vender","hackeo","vender"],"empleado":["vender","compras"]}');
  select menus into m from public.companies where id = ca; r := r||' | guardado (filtra inválidos y duplicados): '||m::text;
  begin perform public.set_company_menus(ca, '{"admin":[],"empleado":["vender"]}'); r := r||' | ACEPTÓ ADMIN SIN SECCIONES'; exception when others then r := r||' | exige al menos una sección: OK'; end;
  perform public.set_company_menus(ca, null); r := r||' | todo habilitado = '||coalesce((select menus::text from public.companies where id=ca),'null');
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
