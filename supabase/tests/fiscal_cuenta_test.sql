-- Prueba de la cuenta fiscal del comercio (042): la configura solo el super admin con dos pasos; la clave va a Vault.
-- Usa un super admin de prueba: corre solo en la base local y en CI. Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); cv uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  r text := ''; v jsonb; sid uuid; sid2 uuid;
begin
  insert into public.fiscal_providers(code,name,country,adapter,url_cert,url_prod) values ('prueba_local','Proveedor de prueba','CL','prueba','http://host.docker.internal:8799','http://host.docker.internal:8799');
  begin insert into public.fiscal_providers(code,name,country,adapter,url_cert,url_prod) values ('otro_cl','Otro','CL','prueba','http://otro.cl','https://otro.cl'); r := r||'ACEPTÓ URL SIN HTTPS'; exception when others then r := r||'url sin https: rechazada'; end;
  insert into public.companies(id,name,prefix,rate,country,iva,rif,legal_name,giro) values (c,'Almacén Sur','AS',1,'CL',19,'76.086.428-5','Almacén Sur SpA','Comercio'),(cv,'Bodega','BV',100,'VE',16,'J-12345678-9','Bodega C.A.',null);
  insert into auth.users(id,email) values (ua,'fq1@t.l'),(us,'fq2@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.fq.a'),(us,null,'super','Super','t.fq.s');

  -- super sin el segundo paso: no
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform public.fiscal_account_set(c,'prueba_local','certificacion','{}','clave-larga-123'); r := r||' | SUPER SIN 2 PASOS CONFIGURÓ'; exception when others then r := r||' | sin dos pasos: '||sqlerrm; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  r := r||' | proveedores CL: '||public.fiscal_providers_list('CL')::text||', VE: '||public.fiscal_providers_list('VE')::text;
  r := r||' | sin cuenta: '||coalesce(public.fiscal_account_get(c)::text, 'nada');
  begin perform public.fiscal_account_set(cv,'prueba_local','certificacion','{}','clave-larga-123'); r := r||' | OTRO PAÍS'; exception when others then r := r||' | otro país: '||sqlerrm; end;
  begin perform public.fiscal_account_set(c,'prueba_local','pruebas','{}','clave-larga-123'); r := r||' | AMBIENTE RARO'; exception when others then r := r||' | ambiente: '||sqlerrm; end;
  begin perform public.fiscal_account_set(c,'prueba_local','certificacion','{}','corta'); r := r||' | CLAVE CORTA'; exception when others then r := r||' | clave corta: '||sqlerrm; end;
  begin perform public.fiscal_account_set(c,'prueba_local','certificacion','{}',null); r := r||' | SIN CLAVE'; exception when others then r := r||' | sin clave: '||sqlerrm; end;
  begin perform public.fiscal_account_set(c,'prueba_local','certificacion','[1]','clave-larga-123'); r := r||' | DATOS RAROS'; exception when others then r := r||' | datos: '||sqlerrm; end;
  begin perform public.update_company(c, '{"fiscal_provider":"prueba_local"}'); r := r||' | ACTIVÓ SIN CUENTA'; exception when others then r := r||' | activar sin cuenta: rechazado'; end;
  v := public.fiscal_account_set(c,'prueba_local','certificacion','{"cuenta":"AS-01"}','clave-larga-123');
  r := r||' | guardada: '||(v->>'provider')||', '||(v->>'environment')||', cuenta '||(v->'settings'->>'cuenta')||', clave '||(v->>'has_secret')||' ····'||(v->>'secret_hint')||', trae la clave '||(v::text like '%clave-larga%');
  perform public.update_company(c, '{"fiscal_provider":"prueba_local"}'); r := r||' | activado: '||(select fiscal_provider from public.companies where id = c);
  execute 'reset role';
  select secret_id into sid from public.fiscal_accounts where company_id = c;
  r := r||' | en Vault: '||((select decrypted_secret from vault.decrypted_secrets where id = sid) = 'clave-larga-123')||', guardada cifrada '||((select secret from vault.secrets where id = sid) <> 'clave-larga-123');

  -- cambiar el ambiente sin tocar la clave, y luego cambiar la clave (mismo secreto en Vault)
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  v := public.fiscal_account_set(c,'prueba_local','produccion',null,''); r := r||' | a producción sin nueva clave: '||(v->>'environment')||', cuenta '||(v->'settings'->>'cuenta')||' ····'||(v->>'secret_hint');
  v := public.fiscal_account_set(c,'prueba_local','produccion','{"cuenta":"AS-02"}','otra-clave-9876'); r := r||' | clave nueva: ····'||(v->>'secret_hint')||', cuenta '||(v->'settings'->>'cuenta');
  execute 'reset role';
  select secret_id into sid2 from public.fiscal_accounts where company_id = c;
  r := r||' | mismo secreto: '||(sid = sid2)||', valor nuevo '||((select decrypted_secret from vault.decrypted_secrets where id = sid) = 'otra-clave-9876')||', secretos del comercio '||(select count(*) from vault.secrets where name = 'fiscal:'||c);
  r := r||' | bitácora: '||(select string_agg(action, ' / ' order by created_at, action) from public.audit_log where company_id = c and action like 'Configuró la cuenta fiscal%');
  r := r||' | clave completa en bitácora: '||(select count(*) from public.audit_log where company_id = c and (action like '%clave-larga%' or action like '%otra-clave%'));

  -- el admin del comercio no la ve ni la cambia
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.fiscal_account_get(c); r := r||' | ADMIN VIO'; exception when others then r := r||' | admin: '||sqlerrm; end;
  begin perform count(*) from public.fiscal_accounts; r := r||' | ADMIN LEYÓ LA TABLA'; exception when others then r := r||' | tabla: '||sqlstate; end;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
