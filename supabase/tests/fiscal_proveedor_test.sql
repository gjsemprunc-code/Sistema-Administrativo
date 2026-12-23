-- Prueba del envío a un proveedor fiscal real (042) con respuestas simuladas en net._http_response. No usa el super admin.
-- Nada sale a la red: pg_net solo envía lo que se confirma, y la prueba termina con un error intencional que deshace todo.
do $$
declare c uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  p1 uuid; k1 uuid; k2 uuid; r text := ''; v jsonb; f1 uuid; f2 uuid; q record; d record; rid bigint; sid uuid;

begin
  insert into public.fiscal_providers(code,name,country,adapter,url_cert,url_prod) values ('prueba_local','Proveedor de prueba','CL','prueba','http://host.docker.internal:8799','http://host.docker.internal:8799');
  insert into public.companies(id,name,prefix,rate,country,iva,rif,legal_name,giro,address) values
    (c,'Almacén Sur','AS',1,'CL',19,'76.086.428-5','Almacén Sur SpA','Venta al por menor','Calle 1'),
    (c2,'Bodega Norte','BN',100,'VE',16,'J-12345678-9','Bodega Norte C.A.',null,null);
  insert into auth.users(id,email) values (ua,'fp1@t.l'),(uv,'fp2@t.l'),(uo,'fp3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.fp.a'),(uv,c,'empleado','Vera','t.fp.v'),(uo,c2,'admin','Otro','t.fp.o');
  insert into public.products(company_id,code,name,prices,taxable,stock) values (c,'1','Pan','{"detal":100000}',true,50) returning id into p1;
  insert into public.customers(company_id,name,doc) values (c,'Cliente RECHAZO','11.111.111-1') returning id into k1;
  insert into public.customers(company_id,name,doc) values (c,'Sin giro','22.222.222-2') returning id into k2;

  -- 1) activar sin cuenta, o con un proveedor de otro país, no se puede
  begin update public.companies set fiscal_provider = 'prueba_local' where id = c; r := r||'ACTIVÓ SIN CUENTA'; exception when others then r := r||'sin cuenta: '||sqlerrm; end;
  sid := vault.create_secret('clave-secreta-1234', 'fiscal:'||c, 'prueba');
  insert into public.fiscal_accounts(company_id,provider,environment,settings,secret_id,secret_hint) values (c,'prueba_local','certificacion','{"cuenta":"AS-01"}',sid,'1234');
  insert into public.fiscal_accounts(company_id,provider,secret_id) values (c2,'prueba_local',sid);
  begin update public.companies set fiscal_provider = 'prueba_local' where id = c2; r := r||' | ACTIVÓ OTRO PAÍS'; exception when others then r := r||' | otro país: rechazado'; end;
  update public.companies set fiscal_provider = 'prueba_local' where id = c; r := r||' | con cuenta: activado';
  begin update public.companies set country = 'VE' where id = c; r := r||' | CAMBIÓ DE PAÍS'; exception when others then r := r||' | cambiar de país con proveedor chileno: rechazado'; end;

  -- 2) la vendedora vende: el documento queda enviado con la clave, la idempotencia y el ambiente
  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('rate',1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',2)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',2380))));
  f1 := (v->>'fiscal_id')::uuid;
  v := public.fiscal_send(f1); r := r||' | enviada: '||(v->>'status');
  execute 'reset role';
  select request_id, environment, attempts, sent_at is not null enviado into d from public.fiscal_documents where id = f1; rid := d.request_id;
  r := r||' | en vuelo: '||(rid is not null)||', ambiente '||d.environment||', intentos '||d.attempts;
  select url, method, headers, convert_from(body,'utf8')::jsonb b into q from net.http_request_queue where id = rid;
  r := r||' | petición: '||q.method||' '||q.url||', clave '||(q.headers->>'Authorization' = 'Bearer clave-secreta-1234')||', idempotencia '||(q.headers->>'Idempotency-Key' = f1::text)
    ||', id '||(q.b->>'id' = f1::text)||', cuenta '||(q.b->>'cuenta')||', tipo '||(q.b->'documento'->>'tipo')||', total '||(q.b->'documento'->'totales'->>'total')||', emisor '||(q.b->'documento'->'emisor'->>'razon_social');
  -- un segundo "Reintentar ahora" no reenvía mientras espera respuesta
  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  v := public.fiscal_send(f1); v := public.fiscal_check(f1);
  execute 'reset role';
  r := r||' | sin reenvío mientras espera: '||((select request_id from public.fiscal_documents where id = f1) = rid)||', peticiones '||(select count(*) from net.http_request_queue where headers->>'Idempotency-Key' = f1::text);

  -- 3) responde el proveedor: aceptado, con PDF; la imagen del timbre solo si es una imagen
  insert into net._http_response(id,status_code,content,timed_out) values (rid,200,'{"estado":"aceptado","folio":41,"pdf_url":"https://proveedor.cl/pdf/41.pdf","timbre_img":"data:image/png;base64,iVBORw0KGgo=","extra":"x"}',false);
  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  v := public.fiscal_check(f1); r := r||' | respuesta: '||(v->>'status')||' folio '||(v->>'folio');
  execute 'reset role';
  select * into d from public.fiscal_documents where id = f1;
  r := r||' | guardado: pdf '||d.pdf_url||', timbre '||(d.response ? 'timbre_img')||', en vuelo '||(d.request_id is not null)||', error '||coalesce(d.error,'ninguno');

  -- 4) proveedor caído (503), sin respuesta, clave rechazada (401), rechazo (422), procesando, respuesta rara, PDF peligroso
  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  v := public.register_sale(jsonb_build_object('rate',1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',1190))));
  f2 := (v->>'fiscal_id')::uuid; perform public.fiscal_send(f2);
  execute 'reset role';
  select request_id into rid from public.fiscal_documents where id = f2;
  insert into net._http_response(id,status_code,content,timed_out) values (rid,503,'{"motivo":"mantención"}',false);
  perform public.fiscal_process(10);
  select status, request_id, error, round(extract(epoch from next_try_at - now()) / 60) m into d from public.fiscal_documents where id = f2;
  r := r||' | 503: '||d.status||', '||d.error||' espera ~'||d.m||' min, en vuelo '||(d.request_id is not null);
  perform public.fiscal_process(10); r := r||' | la tarea respeta la espera: '||((select request_id from public.fiscal_documents where id = f2) is null);
  -- sin respuesta en 90 segundos
  update public.fiscal_documents set next_try_at = now() where id = f2; perform public.fiscal_process(10);
  update public.fiscal_documents set sent_at = now() - interval '2 minutes' where id = f2; perform public.fiscal_process(10);
  select status, error, attempts into d from public.fiscal_documents where id = f2; r := r||' | sin respuesta: '||d.status||', '||d.error||', intentos '||d.attempts;
  -- clave rechazada
  update public.fiscal_documents set next_try_at = now() where id = f2; perform public.fiscal_process(10); select request_id into rid from public.fiscal_documents where id = f2;
  insert into net._http_response(id,status_code,content,timed_out) values (rid,401,'{}',false); perform public.fiscal_process(10);
  select status, error into d from public.fiscal_documents where id = f2; r := r||' | 401: '||d.status||', '||d.error;
  -- procesando: se consulta de nuevo en un minuto
  update public.fiscal_documents set next_try_at = now() where id = f2; perform public.fiscal_process(10); select request_id into rid from public.fiscal_documents where id = f2;
  insert into net._http_response(id,status_code,content,timed_out) values (rid,200,'{"estado":"pendiente"}',false); perform public.fiscal_process(10);
  select status, error, round(extract(epoch from next_try_at - now())) s into d from public.fiscal_documents where id = f2; r := r||' | procesando: '||d.status||', '||d.error||' ('||(d.s between 50 and 61)||')';
  -- respuesta que no es JSON
  update public.fiscal_documents set next_try_at = now() where id = f2; perform public.fiscal_process(10); select request_id into rid from public.fiscal_documents where id = f2;
  insert into net._http_response(id,status_code,content,timed_out) values (rid,200,'<html>error</html>',false); perform public.fiscal_process(10);
  select status, error, response into d from public.fiscal_documents where id = f2; r := r||' | no JSON: '||d.status||', '||d.error||', guardado '||(d.response->>'texto');
  -- acepta con folio de texto (no vale) y luego con un PDF que no es https y un timbre que no es imagen (se descartan)
  update public.fiscal_documents set next_try_at = now() where id = f2; perform public.fiscal_process(10); select request_id into rid from public.fiscal_documents where id = f2;
  insert into net._http_response(id,status_code,content,timed_out) values (rid,200,'{"estado":"aceptado","folio":"9; drop","pdf_url":"javascript:alert(1)","timbre_img":"<svg onload=x>"}',false); perform public.fiscal_process(10);
  select status, error into d from public.fiscal_documents where id = f2; r := r||' | aceptado sin folio válido: '||d.status||', '||d.error;
  update public.fiscal_documents set next_try_at = now() where id = f2; perform public.fiscal_process(10); select request_id into rid from public.fiscal_documents where id = f2;
  insert into net._http_response(id,status_code,content,timed_out) values (rid,200,'{"estado":"aceptado","folio":9,"pdf_url":"javascript:alert(1)","timbre_img":"<svg onload=x>"}',false); perform public.fiscal_process(10);
  select status, folio, pdf_url, response ? 'timbre_img' t, attempts into d from public.fiscal_documents where id = f2;
  r := r||' | datos peligrosos: '||d.status||', folio '||d.folio||', pdf '||coalesce(d.pdf_url,'descartado')||', timbre '||d.t||', intentos en total '||d.attempts;

  -- 5) rechazo del proveedor (422) y validación local sin enviar (al comercio le falta el giro)
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('rate',1,'customer_id',k1,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',1190))));
  f2 := (v->>'fiscal_id')::uuid; perform public.fiscal_send(f2);
  execute 'reset role';
  select request_id into rid from public.fiscal_documents where id = f2;
  insert into net._http_response(id,status_code,content,timed_out) values (rid,422,'{"estado":"rechazado","motivo":"Receptor no autorizado"}',false); perform public.fiscal_process(10);
  select status, error into d from public.fiscal_documents where id = f2; r := r||' | 422: '||d.status||', '||d.error;
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  execute 'reset role'; update public.companies set giro = null where id = c;          -- al comercio le falta el giro
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  v := public.register_sale(jsonb_build_object('rate',1,'customer_id',k2,'items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',1190))));
  f2 := (v->>'fiscal_id')::uuid; v := public.fiscal_send(f2);
  execute 'reset role'; update public.companies set giro = 'Venta al por menor' where id = c;
  select status, error, request_id into d from public.fiscal_documents where id = f2; r := r||' | validación local: '||d.status||', '||d.error||', enviado '||(d.request_id is not null);

  -- 6) permisos: la vendedora y el admin no leen cuentas, proveedores, la clave ni la configuración; otro comercio no consulta
  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  begin perform count(*) from public.fiscal_accounts; r := r||' | VENDEDORA LEYÓ CUENTAS'; exception when others then r := r||' | cuentas: '||sqlstate; end;
  begin perform count(*) from public.fiscal_providers; r := r||' | VENDEDORA LEYÓ PROVEEDORES'; exception when others then r := r||' | proveedores: '||sqlstate; end;
  begin perform count(*) from vault.decrypted_secrets; r := r||' | VENDEDORA LEYÓ CLAVES'; exception when others then r := r||' | claves: '||sqlstate; end;
  r := r||' | ve pdf y estado: '||(select count(*) from public.fiscal_documents where id = f1 and pdf_url is not null);
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.fiscal_account_get(c); r := r||' | ADMIN VIO LA CUENTA'; exception when others then r := r||' | admin cuenta: '||sqlerrm; end;
  begin perform public.fiscal_account_set(c,'prueba_local','produccion','{}','otra-clave-123'); r := r||' | ADMIN CAMBIÓ LA CUENTA'; exception when others then r := r||' | admin configura: '||sqlerrm; end;
  begin perform public.fiscal_providers_list('CL'); r := r||' | ADMIN LISTÓ'; exception when others then r := r||' | admin lista: '||sqlerrm; end;
  begin perform public._fiscal_dispatch(f1, true); r := r||' | ADMIN LLAMÓ AL ENVÍO INTERNO'; exception when others then r := r||' | envío interno: '||sqlstate; end;
  execute 'reset role'; perform set_config('request.jwt.claims', json_build_object('sub',uo,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.fiscal_check(f1); r := r||' | OTRO COMERCIO CONSULTÓ'; exception when others then r := r||' | otro comercio: '||sqlerrm; end;
  execute 'reset role';
  -- la clave no queda en el documento ni en la bitácora
  r := r||' | clave en documentos: '||(select count(*) from public.fiscal_documents where company_id = c and (payload::text || coalesce(response::text,'')) like '%clave-secreta%')
    ||', en bitácora: '||(select count(*) from public.audit_log where company_id = c and action like '%clave-secreta%');
  raise exception 'RESULTADO:%', r;
end $$;
