#!/usr/bin/env python3
"""Caso QA-005: dos cajeros venden la última unidad al mismo tiempo. Solo una venta debe pasar.

Abre dos sesiones reales de la base (dos procesos psql). La primera vende la última unidad y mantiene su transacción
abierta 3 segundos; la segunda intenta vender la misma unidad mientras tanto. Se comprueba que la segunda espera y es
rechazada con "Solo hay 0 disponibles", que queda una sola venta y que la existencia termina en 0 (nunca negativa).

Crea un comercio de prueba y lo borra al terminar. Igual que pruebas_bd.py, solo corre contra una base local.
Uso: python3 scripts/concurrencia.py
"""
import os, subprocess, sys, time, uuid

env = dict(os.environ)
env.setdefault('PGHOST', '127.0.0.1'); env.setdefault('PGPORT', '54322')
env.setdefault('PGUSER', 'postgres'); env.setdefault('PGPASSWORD', 'postgres'); env.setdefault('PGDATABASE', 'postgres')
if env['PGHOST'] not in ('127.0.0.1', 'localhost', '::1'):
    sys.exit('Esta prueba solo corre contra una base local (PGHOST=127.0.0.1).')

def psql(sql, check=True):
    p = subprocess.run(['psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql], env=env, capture_output=True, text=True)
    if check and p.returncode: sys.exit('Error preparando la prueba:\n' + p.stderr)
    return p.stdout.strip()

c, u0, u1, u2 = (str(uuid.uuid4()) for _ in range(4))
psql(f"""
insert into public.companies(id,name,prefix,rate) values ('{c}','Concurrencia Prueba','CQ',100);
insert into auth.users(id,email) values ('{u0}','cq0@t.l'),('{u1}','cq1@t.l'),('{u2}','cq2@t.l');
insert into public.profiles(id,company_id,role,name,username) values ('{u0}','{c}','admin','Admin','t.cq.0'),('{u1}','{c}','empleado','Caja 1','t.cq.1'),('{u2}','{c}','empleado','Caja 2','t.cq.2');
insert into public.products(company_id,code,name,cost,prices,taxable,stock) values ('{c}','1','Última harina',500,'{{"detal":1000}}',false,0);
""")
prod = psql(f"select id from public.products where company_id = '{c}'")

def como(u):
    return f"select from set_config('request.jwt.claims', '{{\"sub\":\"{u}\",\"role\":\"authenticated\",\"aal\":\"aal1\"}}', false); set role authenticated;"

psql(como(u0) + f" select public.adjust_stock('{prod}', 'in', 1, 'Última unidad');")   # como en la aplicación
for u in (u1, u2):
    psql(como(u) + " select public.open_shift(0, 0);")

venta = ("select public.register_sale('{\"client_ref\":\"%s\",\"items\":[{\"product_id\":\"" + prod +
         "\",\"qty\":1}],\"payments\":[{\"method\":\"usd\",\"amount_native\":10}]}'::jsonb)->>'number';")

def sesion(u, espera):
    sql = f"\\set ON_ERROR_STOP 1\nbegin;\n{como(u)}\n{venta % uuid.uuid4()}\nselect pg_sleep({espera});\ncommit;\n"
    return subprocess.Popen(['psql', '-X', '-q', '-At'], env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True), sql

r = []
a, sa = sesion(u1, 3); b, sb = sesion(u2, 0)
t0 = time.time(); a.stdin.write(sa); a.stdin.close()
time.sleep(0.8)                      # la primera ya tomó la unidad y sigue con su transacción abierta
b.stdin.write(sb); b.stdin.close()
oa, ea = a.communicate(timeout=30); ob, eb = b.communicate(timeout=30); tb = time.time() - t0
r.append(('primera venta registrada', a.returncode == 0 and 'CQ-' in oa, oa.strip() or ea.strip()))
r.append(('segunda espera a la primera (no lee la existencia vieja)', tb >= 2.5, f'{tb:.1f} s'))
r.append(('segunda rechazada por existencia', b.returncode != 0 and 'Solo hay 0 disponibles de Última harina' in eb, eb.strip().splitlines()[0] if eb.strip() else ob.strip()))
r.append(('una sola venta', psql(f"select count(*) from public.sales where company_id = '{c}'") == '1', ''))
stock = psql(f"select stock from public.products where id = '{prod}'") + ' / bodega ' + psql(f"select coalesce(sum(qty), 0) from public.product_stock where product_id = '{prod}'")
r.append(('existencia final 0 (nunca negativa)', stock == '0.000 / bodega 0.000', stock))

# limpieza: borra todo lo del comercio de prueba (varias pasadas por las llaves foráneas)
psql(f"""do $$ declare t text; n int := 0; begin
  set local session_replication_role = replica;   -- sin disparadores ni llaves foráneas durante la limpieza
  for t in select table_name from information_schema.columns where table_schema = 'public' and column_name = 'company_id' and table_name <> 'companies'
           and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') loop
    execute format('delete from public.%I where company_id = %L', t, '{c}');
  end loop;
  delete from public.companies where id = '{c}'; delete from auth.users where id in ('{u0}', '{u1}', '{u2}');
end $$;""")
r.append(('limpieza: no queda el comercio de prueba', psql(f"select count(*) from public.companies where id = '{c}'") == '0', ''))

fallas = 0
for nombre, ok, det in r:
    print(('correcto ' if ok else 'FALLA    ') + nombre + (f' ({det})' if det else ''))
    fallas += not ok
print('TODO CORRECTO' if not fallas else f'{fallas} comprobación(es) fallaron')
sys.exit(1 if fallas else 0)
