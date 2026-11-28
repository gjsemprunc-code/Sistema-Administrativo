-- Prueba de separación entre comercios y permisos por rol.
-- Todo ocurre dentro de un bloque que termina con un error intencional: así se deshace y no deja datos.
do $$
declare
  ca uuid := gen_random_uuid(); cb uuid := gen_random_uuid();
  ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  r text := ''; n int; ok boolean;
  procedure_as text;
begin
  insert into public.companies(id,name,prefix) values (ca,'Comercio A','CA'),(cb,'Comercio B','CB');
  insert into auth.users(id,email) values (ua,'a@test.local'),(ue,'e@test.local'),(ub,'b@test.local'),(us,'s@test.local');
  insert into public.profiles(id,company_id,role,name,username) values
    (ua,ca,'admin','Admin A','test.admin.a'),(ue,ca,'empleado','Vendedor A','test.vend.a'),
    (ub,cb,'admin','Admin B','test.admin.b'),(us,null,'super','Super','test.super');
  insert into public.products(company_id,code,name,cost,prices) values (ca,'1','Producto A',100,'{"detal":200}'),(cb,'1','Producto B',100,'{"detal":200}');
  insert into public.audit_log(company_id,user_id,action) values (ca,ua,'x'),(cb,ub,'y');
  insert into public.customers(company_id,name) values (ca,'Cliente A'),(cb,'Cliente B');

  -- ===== Vendedor del comercio A =====
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.products; r := r || ' | vendedorA ve productos: '||n;
  select count(*) into n from public.products where company_id = cb; r := r || ' | vendedorA ve productos de B: '||n;
  select count(*) into n from public.companies; r := r || ' | vendedorA ve comercios: '||n;
  select count(*) into n from public.audit_log; r := r || ' | vendedorA ve registro: '||n;
  begin perform cost from public.products limit 1; r := r || ' | vendedorA LEE COSTOS'; exception when insufficient_privilege then r := r || ' | vendedorA no lee costos: OK'; end;
  begin insert into public.products(company_id,code,name) values (ca,'2','Hack'); r := r || ' | vendedorA CREÓ PRODUCTO'; exception when others then r := r || ' | vendedorA no crea productos: OK'; end;
  begin update public.products set stock = 999; get diagnostics n = row_count; r := r || ' | vendedorA cambió existencia en '||n||' filas'; exception when others then r := r || ' | vendedorA no cambia existencia: OK'; end;
  begin insert into public.customers(company_id,name,credit_limit) values (ca,'Cliente',0); r := r || ' | vendedorA crea cliente sin crédito: OK'; exception when others then r := r || ' | vendedorA NO PUDO crear cliente: '||sqlerrm; end;
  begin insert into public.customers(company_id,name,credit_limit) values (ca,'Cliente2',10000); r := r || ' | vendedorA ASIGNÓ CRÉDITO'; exception when others then r := r || ' | vendedorA no asigna crédito: OK'; end;
  begin insert into public.customers(company_id,name) values (cb,'Intruso'); r := r || ' | vendedorA CREÓ EN B'; exception when others then r := r || ' | vendedorA no escribe en B: OK'; end;
  begin perform public.customer_balance((select id from public.customers where company_id = cb limit 1)); r := r || ' | VENDEDOR A VIO SALDO DE CLIENTE DE B'; exception when others then r := r || ' | saldo de cliente de otro comercio bloqueado: OK'; end;
  select count(*) into n from public.customer_balances(); r := r || ' | saldos visibles (solo su comercio): '||n;
  begin delete from public.audit_log; get diagnostics n = row_count; r := r || ' | vendedorA borró registro: '||n; exception when others then r := r || ' | registro no se borra: OK'; end;
  execute 'reset role';

  -- ===== Administrador del comercio A =====
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.products; r := r || ' | adminA ve productos: '||n;
  select count(*) into n from public.product_costs(); r := r || ' | adminA ve costos de: '||n;
  select count(*) into n from public.audit_log; r := r || ' | adminA ve registro: '||n;
  begin update public.products set name='Nuevo' where company_id=cb; get diagnostics n = row_count; r := r || ' | adminA modificó en B: '||n||' filas'; exception when others then r := r || ' | adminA no modifica B: OK'; end;
  begin update public.products set stock = 5 where company_id=ca; r := r || ' | adminA CAMBIÓ EXISTENCIA DIRECTO'; exception when others then r := r || ' | existencia solo por movimientos: OK'; end;
  begin update public.companies set plan='pro'; get diagnostics n = row_count; r := r || ' | adminA cambió su plan: '||n; exception when others then r := r || ' | adminA no cambia su plan: OK'; end;
  begin update public.profiles set role='super' where id=ua; get diagnostics n = row_count; r := r || ' | adminA se hizo super: '||n; exception when others then r := r || ' | adminA no se sube de rol: OK'; end;
  execute 'reset role';

  -- ===== Super admin =====
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.companies where id in (ca,cb); r := r || ' | super ve comercios: '||n;
  execute 'reset role';

  -- ===== Comercio suspendido =====
  update public.companies set status='suspendido' where id=ca;
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.products; r := r || ' | suspendido ve productos: '||n;
  execute 'reset role';

  -- ===== Anónimo =====
  execute 'set local role anon';
  begin select count(*) into n from public.products; r := r || ' | ANÓNIMO VE '||n; exception when insufficient_privilege then r := r || ' | anónimo sin acceso: OK'; end;
  execute 'reset role';

  raise exception 'RESULTADO%', r;
end $$;
