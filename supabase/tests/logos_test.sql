-- Prueba de permisos del logo: cada comercio solo escribe en su carpeta; vendedores no escriben.
-- Termina con un error intencional para deshacer todo.
do $$
declare
  ca uuid := gen_random_uuid(); cb uuid := gen_random_uuid();
  ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  r text := ''; v text;
begin
  insert into public.companies(id,name,prefix) values (ca,'Comercio A','CA'),(cb,'Comercio B','CB');
  insert into auth.users(id,email) values (ua,'la@test.local'),(ue,'le@test.local'),(us,'ls@test.local');
  insert into public.profiles(id,company_id,role,name,username) values
    (ua,ca,'admin','Admin A','test.logo.a'),(ue,ca,'empleado','Vendedor A','test.logo.e'),(us,null,'super','Super','test.logo.s');

  -- vendedor A
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true);
  execute 'set local role authenticated';
  begin insert into storage.objects(bucket_id,name) values ('logos', ca||'/logo-1.png'); r := r||' | VENDEDOR SUBIÓ LOGO'; exception when others then r := r||' | vendedor no sube logo: OK'; end;
  begin perform public.set_company_logo(ca, null); r := r||' | VENDEDOR CAMBIÓ LOGO'; exception when others then r := r||' | vendedor no cambia logo: OK'; end;
  execute 'reset role';

  -- administrador A
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true);
  execute 'set local role authenticated';
  begin insert into storage.objects(bucket_id,name) values ('logos', ca||'/logo-2.png'); r := r||' | adminA sube en su carpeta: OK'; exception when others then r := r||' | adminA NO PUDO subir: '||sqlerrm; end;
  begin insert into storage.objects(bucket_id,name) values ('logos', cb||'/logo-3.png'); r := r||' | ADMIN A SUBIÓ EN B'; exception when others then r := r||' | adminA no sube en B: OK'; end;
  begin insert into storage.objects(bucket_id,name) values ('logos', 'otra/logo-4.png'); r := r||' | ADMIN A SUBIÓ FUERA'; exception when others then r := r||' | adminA no sube fuera de carpetas: OK'; end;
  begin v := public.set_company_logo(null, ca||'/logo-2.png'); r := r||' | adminA asigna su logo: OK'; exception when others then r := r||' | adminA NO PUDO asignar: '||sqlerrm; end;
  begin perform public.set_company_logo(cb, null); r := r||' | ADMIN A CAMBIÓ LOGO DE B'; exception when others then r := r||' | adminA no toca logo de B: OK'; end;
  begin perform public.set_company_logo(null, ca||'/logo-999.png'); r := r||' | ACEPTÓ ARCHIVO INEXISTENTE'; exception when others then r := r||' | archivo inexistente rechazado: OK'; end;
  begin perform public.set_company_logo(null, ca||'/../x.png'); r := r||' | ACEPTÓ RUTA RARA'; exception when others then r := r||' | ruta inválida rechazada: OK'; end;
  r := r||' | whoami trae logo: '||coalesce(public.whoami()->'company'->>'logo_path','(nada)');
  execute 'reset role';

  -- super admin
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true);
  execute 'set local role authenticated';
  begin insert into storage.objects(bucket_id,name) values ('logos', cb||'/logo-5.png'); perform public.set_company_logo(cb, cb||'/logo-5.png'); r := r||' | super asigna logo a B: OK'; exception when others then r := r||' | SUPER NO PUDO: '||sqlerrm; end;
  execute 'reset role';

  raise exception 'RESULTADO:%', r;
end $$;
