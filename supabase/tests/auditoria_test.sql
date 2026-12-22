-- Prueba de la auditoría estructurada (027). Termina con un error intencional para deshacer todo.
do $$
declare c uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  p1 uuid; k uuid; r text := ''; n int; a public.audit_log; v jsonb;
begin
  insert into public.companies(id,name,prefix,rate) values (c,'Bodega Auditoría','BA',100),(c2,'Otra','OT',100);
  insert into auth.users(id,email) values (ua,'au1@t.l'),(uv,'au2@t.l'),(ub,'au3@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,c,'admin','Admin','t.au.a'),(uv,c,'empleado','Vende','t.au.v'),(ub,c2,'admin','Admin B','t.au.b');

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  -- crear producto
  insert into public.products(company_id,code,name,cost,prices,taxable,stock) values (c,'A1','Arroz',800,'{"detal":1000,"mayor":900}',true,50) returning id into p1;
  select count(*) into n from public.audit_log where entity = 'producto' and entity_id = p1; r := r||' | crear producto queda registrado: '||n||' (esperado 1)';

  -- cambio de precio y costo con motivo (encabezado x-motivo en base64)
  perform set_config('request.headers', json_build_object('x-motivo', encode(convert_to('Alza del proveedor ñandú', 'UTF8'), 'base64'))::text, true);
  update public.products set cost = 850, prices = '{"detal":1100,"mayor":900}' where id = p1;
  select * into a from public.audit_log where entity = 'producto' and entity_id = p1 order by id desc limit 1;
  r := r||' | acción: '||a.action;
  r := r||' | costo antes '||(a.changes->'costo'->>'antes')||' después '||(a.changes->'costo'->>'despues');
  r := r||' | detal antes '||(a.changes->'precio_detal'->>'antes')||' después '||(a.changes->'precio_detal'->>'despues')||', mayor sin cambio registrado: '||(a.changes ? 'precio_mayor');
  r := r||' | motivo: '||coalesce(a.reason,'∅')||' | usuario correcto: '||(a.user_id = ua);

  -- encabezado inválido: se guarda igual, sin motivo
  perform set_config('request.headers', '{"x-motivo":"%%%no-es-base64"}', true);
  update public.products set cost = 860 where id = p1;
  select * into a from public.audit_log where entity = 'producto' and entity_id = p1 order by id desc limit 1;
  r := r||' | motivo inválido no impide guardar: costo '||(select x.cost from public.product_costs() x where x.id = p1)||', motivo '||coalesce(a.reason,'∅');
  perform set_config('request.headers', '', true);

  -- cambiar solo el stock (kardex aparte) no genera registro de producto
  select count(*) into n from public.audit_log where entity = 'producto' and entity_id = p1;
  perform public.adjust_stock(p1, 'in', 5, 'Reposición');
  r := r||' | ajuste de stock no duplica registro de producto: '||((select count(*) from public.audit_log where entity = 'producto' and entity_id = p1) = n);

  -- configuración del comercio
  perform public.update_settings('{"iva": 8, "max_discount": 7}');
  select * into a from public.audit_log where entity = 'comercio' and entity_id = c order by id desc limit 1;
  r := r||' | configuración: '||a.action||' (iva '||(a.changes->'iva'->>'antes')||'→'||(a.changes->'iva'->>'despues')||')';

  -- una venta mueve la numeración del comercio pero no genera registro de configuración
  select count(*) into n from public.audit_log where entity = 'comercio';
  perform public.open_shift(0,0);
  v := public.register_sale(jsonb_build_object('items',jsonb_build_array(jsonb_build_object('product_id',p1,'qty',1)),'payments',jsonb_build_array(jsonb_build_object('method','usd','amount_native',20))));
  r := r||' | venta no genera registro de configuración: '||((select count(*) from public.audit_log where entity = 'comercio') = n);

  -- permisos de usuario
  perform public.set_user_menus(uv, '["vender","ventas"]');
  perform public.set_user_active(uv, false);
  select count(*) into n from public.audit_log where entity = 'usuario' and entity_id = uv; r := r||' | cambios de menú y estado del vendedor: '||n||' registros (esperado 2)';

  -- condiciones de cliente
  insert into public.customers(company_id,name,doc,credit_limit) values (c,'Ramón','V-1',1000) returning id into k;
  update public.customers set credit_limit = 5000 where id = k;
  select * into a from public.audit_log where entity = 'cliente' and entity_id = k order by id desc limit 1;
  r := r||' | cliente: '||a.action||' ('||(a.changes->'limite_credito'->>'antes')||'→'||(a.changes->'limite_credito'->>'despues')||')';
  update public.customers set phone = '0414' where id = k;
  r := r||' | cambiar teléfono no se registra: '||((select count(*) from public.audit_log where entity = 'cliente' and entity_id = k) = 1);

  -- exportación
  perform public.log_export('el inventario a Excel', 120);
  select * into a from public.audit_log where entity = 'exportacion' and company_id = c order by id desc limit 1;
  r := r||' | exportación: '||a.action||', filas '||(a.changes->>'filas');
  begin perform public.log_export('', 1); r := r||' | EXPORTACIÓN VACÍA ACEPTADA'; exception when others then r := r||' | exportación sin descripción rechazada: OK'; end;

  -- el cliente no puede falsificar los campos estructurados
  begin insert into public.audit_log(company_id, action, entity, changes) values (c, 'falso', 'producto', '{}'); r := r||' | CLIENTE FALSIFICÓ CAMPOS';
  exception when others then r := r||' | no se pueden escribir campos estructurados desde la aplicación: OK'; end;
  begin perform public._audit(c, 'producto', p1, 'falso', '{}'); r := r||' | CLIENTE LLAMÓ A _audit';
  exception when others then r := r||' | función interna no expuesta: OK'; end;
  execute 'reset role';

  -- lectura: el vendedor no ve el registro; el admin de otro comercio tampoco
  update public.profiles set active = true where id = uv;
  perform set_config('request.jwt.claims', json_build_object('sub',uv,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.audit_log; r := r||' | vendedor ve registros: '||n;
  begin perform public.log_export('el comprobante', 1); r := r||', vendedor registra impresión: OK'; exception when others then r := r||', VENDEDOR NO PUDO REGISTRAR: '||sqlerrm; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',ub,'role','authenticated','aal','aal1')::text, true); execute 'set local role authenticated';
  select count(*) into n from public.audit_log where company_id = c; r := r||' | admin de otro comercio ve: '||n;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
