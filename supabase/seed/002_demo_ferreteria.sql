-- Catálogo de ejemplo para el comercio de demostración "Ferretería Demo" (prefijo FD). Idempotente.
with c as (select id from public.companies where name = 'Ferretería Demo' and prefix = 'FD')
insert into public.products (company_id, code, barcode, name, category, cost, prices, taxable, stock, min_stock)
select c.id, v.code, v.bar, v.name, v.cat, v.cost, jsonb_build_object('detal', v.price, 'mayor', round(v.price * 0.88)), true, v.stock, v.min
from c, (values
  ('1000','7591234567890','Martillo 16 oz','Herramientas',520,850,24,6),
  ('1001',null,'Destornillador plano','Herramientas',180,320,3,6),
  ('1002',null,'Cinta métrica 5 m','Herramientas',240,420,22,6),
  ('1003','7590000000031','Tornillo 1/4 x 100','Tornillería',150,280,23,6),
  ('1004',null,'Clavos 2" 1 kg','Tornillería',190,310,43,6),
  ('1005',null,'Taco plástico x50','Tornillería',90,170,2,6),
  ('1006',null,'Cable 12 AWG metro','Electricidad',65,110,35,6),
  ('1007',null,'Bombillo LED 9 W','Electricidad',110,200,51,6),
  ('1008',null,'Tomacorriente doble','Electricidad',160,290,32,6),
  ('1009',null,'Pintura blanca galón','Pinturas',1450,2200,4,6),
  ('1010',null,'Brocha 3"','Pinturas',140,260,40,6),
  ('1011',null,'Rodillo 9"','Pinturas',280,480,48,6)
) as v(code, bar, name, cat, cost, price, stock, min)
on conflict (company_id, code) do nothing;

with c as (select id from public.companies where name = 'Ferretería Demo' and prefix = 'FD')
insert into public.customers (company_id, name, doc, phone, price_list, credit_limit)
select c.id, v.name, v.doc, v.phone, v.list, v.lim from c, (values
  ('Constructora Ávila','J-41222333-4','0414-555-0201','mayor',50000),
  ('Ramón Díaz','V-9876543','0412-555-0303','detal',2000),
  ('Andrea López','V-20111222','0424-555-0404','detal',0)
) as v(name, doc, phone, list, lim)
where not exists (select 1 from public.customers k where k.company_id = c.id and k.doc = v.doc);

with c as (select id from public.companies where name = 'Ferretería Demo' and prefix = 'FD')
insert into public.suppliers (company_id, name, rif, phone)
select c.id, 'Importadora Hierros CA', 'J-29555111-0', '0212-555-0901' from c
where not exists (select 1 from public.suppliers s where s.company_id = c.id);

select (select count(*) from public.products p join public.companies c on c.id = p.company_id where c.prefix = 'FD') productos,
       (select count(*) from public.customers k join public.companies c on c.id = k.company_id where c.prefix = 'FD') clientes;
