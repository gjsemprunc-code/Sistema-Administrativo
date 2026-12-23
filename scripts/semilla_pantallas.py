#!/usr/bin/env python3
"""Semilla para las pruebas de pantalla: comercios de Venezuela y Chile con usuarios, productos y existencias, y un
comercio chileno que emite con el proveedor fiscal FALSO (scripts/proveedor_prueba.py en el puerto 8799).

Solo corre contra un Supabase local (CI o la máquina del desarrollador). Los usuarios y la clave son de prueba y
solo existen en esa base temporal.

Uso: python3 scripts/semilla_pantallas.py estado.json     (estado.json = salida de `supabase status -o json`)
"""
import json, os, subprocess, sys, urllib.request

st = json.load(open(sys.argv[1]))
api = st.get('API_URL', '')
if not api.startswith(('http://127.0.0.1', 'http://localhost')):
    sys.exit('La semilla de pantallas solo corre contra un Supabase local.')
key = st.get('SERVICE_ROLE_KEY') or st['SECRET_KEY']
CLAVE = 'Prueba-Local-123'

def usuario(nombre: str) -> str:
    req = urllib.request.Request(api + '/auth/v1/admin/users', method='POST',
        data=json.dumps({'email': nombre + '@usuarios.cajaclara.invalid', 'password': CLAVE, 'email_confirm': True}).encode(),
        headers={'apikey': key, 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'})
    return json.load(urllib.request.urlopen(req))['id']

U = {n: usuario(n) for n in ('e2e.admin', 'e2e.sup', 'e2e.vend', 'e2e.cl', 'e2e.prov')}
VE, CL, PR = '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'

sql = f"""
insert into public.companies(id,name,prefix,rate,iva,address,rif,legal_name,fiscal_provider)
  values ('{VE}','Bodega Prueba','BP',100,16,'Av. Bolívar 10','J-12345678-9','Bodega Prueba C.A.','simulador');
insert into public.companies(id,name,prefix,rate,iva,country,address,rif,legal_name,giro,fiscal_provider)
  values ('{CL}','Almacén Prueba','AP',1,19,'CL','Av. Matta 50','76.086.428-5','Almacén Prueba SpA','Almacén','simulador');
insert into public.profiles(id,company_id,role,name,username,must_change_password) values
  ('{U['e2e.admin']}','{VE}','admin','Ana Admin','e2e.admin',false),
  ('{U['e2e.sup']}','{VE}','supervisor','Sonia Supervisora','e2e.sup',false),
  ('{U['e2e.vend']}','{VE}','empleado','Elsa Vendedora','e2e.vend',false),
  ('{U['e2e.cl']}','{CL}','admin','Carla Chile','e2e.cl',false);
-- comercio con proveedor real (el falso): cuenta en certificación y su clave en Vault
insert into public.fiscal_providers(code,name,country,adapter,url_cert,url_prod)
  values ('prueba_local','Proveedor de prueba','CL','prueba','http://host.docker.internal:8799','http://host.docker.internal:8799');
insert into public.companies(id,name,prefix,rate,iva,country,address,rif,legal_name,giro)
  values ('{PR}','Tienda Proveedor','TP',1,19,'CL','Av. Sur 9','77.777.777-7','Tienda Proveedor SpA','Almacén');
insert into public.fiscal_accounts(company_id,provider,environment,settings,secret_id,secret_hint)
  values ('{PR}','prueba_local','certificacion','{{"cuenta":"TP-01"}}',vault.create_secret('clave-de-prueba-local','fiscal:{PR}','prueba'),'ocal');
update public.companies set fiscal_provider = 'prueba_local' where id = '{PR}';
insert into public.profiles(id,company_id,role,name,username,must_change_password) values ('{U['e2e.prov']}','{PR}','admin','Pablo Proveedor','e2e.prov',false);
insert into public.products(company_id,code,name,category,cost,prices,taxable,stock) values
  ('{VE}','H1','Harina','Víveres',500,'{{"detal":1000}}',true,0),
  ('{VE}','A1','Arroz','Víveres',300,'{{"detal":600}}',false,0),
  ('{CL}','P1','Pan amasado','Panadería',50000,'{{"detal":100000}}',true,0),
  ('{PR}','P1','Pan amasado','Panadería',50000,'{{"detal":100000}}',true,0);
insert into public.customers(company_id,name,doc) values ('{CL}','Ferretería Sur','11.111.111-1');
do $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub','{U['e2e.admin']}','role','authenticated','aal','aal1')::text, true);
  execute 'set local role authenticated';
  perform public.adjust_stock(id,'set',50,'inicial',null) from public.products where company_id='{VE}';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub','{U['e2e.cl']}','role','authenticated','aal','aal1')::text, true);
  execute 'set local role authenticated';
  perform public.adjust_stock(id,'set',50,'inicial',null) from public.products where company_id='{CL}';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub','{U['e2e.prov']}','role','authenticated','aal','aal1')::text, true);
  execute 'set local role authenticated';
  perform public.adjust_stock(id,'set',50,'inicial',null) from public.products where company_id='{PR}';
  execute 'reset role';
end $$;
"""
env = dict(os.environ, PGPASSWORD=os.environ.get('PGPASSWORD', 'postgres'))
subprocess.run(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres'],
               input=sql, text=True, env=env, check=True)
print('Semilla de pantallas lista: Bodega Prueba (VE), Almacén Prueba (CL) y Tienda Proveedor (CL, proveedor de prueba).')
