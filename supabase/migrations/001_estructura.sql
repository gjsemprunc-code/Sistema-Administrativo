-- =====================================================================
-- Caja Clara · Migración 001: estructura base multi-comercio
-- Montos en centavos de dólar (bigint). Montos en moneda original: numeric.
-- Seguridad: RLS en todas las tablas; nada para "anon"; documentos inmutables.
-- =====================================================================
begin;

-- ---------- Comercios y perfiles ----------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 120),
  business_type text not null default 'Comercio',
  rif text not null default '—',
  phone text, address text,
  plan text not null default 'prueba' check (plan in ('prueba','basico','pro')),
  status text not null default 'activo' check (status in ('activo','suspendido')),
  rate numeric(14,4) not null default 0 check (rate >= 0),
  rate_at timestamptz,
  iva numeric(5,2) not null default 16 check (iva between 0 and 100),
  prefix text not null default 'DOC' check (prefix ~ '^[A-Z0-9]{1,4}$'),
  next_number integer not null default 1,
  next_nc integer not null default 1,
  next_purchase integer not null default 1,
  taxpayer text not null default 'ordinario' check (taxpayer in ('ordinario','especial')),
  igtf boolean not null default false,
  max_discount numeric(5,2) not null default 5 check (max_discount between 0 and 100),
  receipt_footer text check (length(receipt_footer) <= 120),
  logo_path text,
  price_lists jsonb not null default '[{"key":"detal","name":"Detal"},{"key":"mayor","name":"Mayor"}]',
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete restrict,
  role text not null check (role in ('super','admin','empleado')),
  name text not null check (length(name) between 2 and 80),
  username text not null unique check (username ~ '^[a-z0-9._-]{3,40}$'),
  active boolean not null default true,
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(),
  check ((role = 'super') = (company_id is null))
);

-- ---------- Funciones de identidad (usadas por las políticas) ----------
create or replace function public.my_company() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.company_id from public.profiles p
  join public.companies c on c.id = p.company_id
  where p.id = auth.uid() and p.active and c.status = 'activo'
$$;
create or replace function public.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.active
$$;
create or replace function public.is_super() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.role = 'super' from public.profiles p where p.id = auth.uid() and p.active), false)
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.my_role() = 'admin' and public.my_company() is not null
$$;
revoke all on function public.my_company(), public.my_role(), public.is_super(), public.is_admin() from public, anon;
grant execute on function public.my_company(), public.my_role(), public.is_super(), public.is_admin() to authenticated;

-- ---------- Catálogo ----------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  code text not null, barcode text,
  name text not null check (length(name) between 1 and 120),
  category text not null default 'General',
  unit text not null default 'und',
  cost bigint not null default 0 check (cost >= 0),
  prices jsonb not null default '{}',
  taxable boolean not null default true,
  stock numeric(14,3) not null default 0,
  min_stock numeric(14,3) not null default 0 check (min_stock >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (company_id, code)
);
create unique index products_barcode_uq on public.products(company_id, barcode) where barcode is not null;

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null check (length(name) between 1 and 120),
  doc text, phone text,
  price_list text not null default 'detal',
  credit_limit bigint not null default 0 check (credit_limit >= 0),
  created_at timestamptz not null default now()
);
create unique index customers_doc_uq on public.customers(company_id, upper(regexp_replace(doc,'\W','','g'))) where doc is not null;

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null, rif text, phone text,
  created_at timestamptz not null default now()
);

-- ---------- Caja ----------
create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  user_id uuid not null references public.profiles(id),
  opened_at timestamptz not null default now(),
  fund_usd numeric(14,2) not null default 0 check (fund_usd >= 0),
  fund_ves numeric(16,2) not null default 0 check (fund_ves >= 0),
  status text not null default 'abierto' check (status in ('abierto','cerrado')),
  closed_at timestamptz, closed_by uuid references public.profiles(id),
  expected jsonb, counted jsonb
);
create unique index shifts_one_open on public.shifts(company_id, user_id) where status = 'abierto';

-- ---------- Documentos de venta (inmutables) ----------
create table public.sales (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  number text not null,
  created_at timestamptz not null default now(),
  user_id uuid not null references public.profiles(id),
  shift_id uuid not null references public.shifts(id),
  customer_id uuid references public.customers(id),
  price_list text not null default 'detal',
  subtotal bigint not null, iva bigint not null, total bigint not null,
  discount bigint not null default 0, igtf bigint not null default 0,
  change_amount bigint not null default 0, change_currency text not null default 'USD' check (change_currency in ('USD','VES')),
  rate numeric(14,4) not null,
  status text not null default 'ok' check (status in ('ok','parcial','devuelta')),
  client_ref uuid unique,                -- id generado en el equipo (evita duplicar al sincronizar)
  unique (company_id, number)
);
create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id),
  company_id uuid not null references public.companies(id),
  product_id uuid references public.products(id),
  name text not null, qty numeric(14,3) not null check (qty > 0),
  price bigint not null, list_price bigint not null, discount_pct numeric(5,2) not null default 0,
  cost bigint not null default 0, tax_rate numeric(5,2) not null default 0
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id),
  company_id uuid not null references public.companies(id),
  method text not null check (method in ('usd','ves','pm','pos','zelle','credito')),
  amount_native numeric(16,2) not null check (amount_native > 0),
  usd bigint not null, igtf bigint not null default 0,
  reference text,
  verified boolean not null default false, verified_by uuid references public.profiles(id), verified_at timestamptz
);

create table public.credit_notes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  number text not null,
  sale_id uuid not null references public.sales(id),
  customer_id uuid references public.customers(id),
  user_id uuid not null references public.profiles(id),
  authorized_by uuid references public.profiles(id),
  shift_id uuid references public.shifts(id),
  created_at timestamptz not null default now(),
  subtotal bigint not null, iva bigint not null, total bigint not null,
  reason text not null, restock boolean not null,
  refund_method text not null check (refund_method in ('usd','ves','pm','saldo')),
  refund_native numeric(16,2) not null,
  unique (company_id, number)
);
create table public.credit_note_items (
  id uuid primary key default gen_random_uuid(),
  credit_note_id uuid not null references public.credit_notes(id),
  company_id uuid not null references public.companies(id),
  product_id uuid references public.products(id),
  name text not null, qty numeric(14,3) not null check (qty > 0),
  price bigint not null, cost bigint not null, tax_rate numeric(5,2) not null
);

create table public.receipts (           -- abonos de clientes
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  customer_id uuid not null references public.customers(id),
  user_id uuid not null references public.profiles(id),
  shift_id uuid references public.shifts(id),
  method text not null, amount_native numeric(16,2) not null check (amount_native > 0), usd bigint not null,
  created_at timestamptz not null default now()
);

-- ---------- Compras, gastos e inventario ----------
create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  number text not null, supplier_id uuid not null references public.suppliers(id),
  supplier_doc text, user_id uuid not null references public.profiles(id),
  total bigint not null, status text not null default 'pendiente' check (status in ('pendiente','pagada')),
  created_at timestamptz not null default now(),
  unique (company_id, number)
);
create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id),
  company_id uuid not null references public.companies(id),
  product_id uuid not null references public.products(id),
  name text not null, qty numeric(14,3) not null check (qty > 0), cost bigint not null check (cost >= 0)
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  kind text not null check (kind in ('gasto','retiro')),
  category text not null, description text not null,
  method text not null, amount_native numeric(16,2) not null check (amount_native > 0), usd bigint not null,
  user_id uuid not null references public.profiles(id), shift_id uuid references public.shifts(id),
  created_at timestamptz not null default now()
);
create table public.stock_moves (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  product_id uuid not null references public.products(id),
  qty numeric(14,3) not null, reason text not null,
  ref_type text, ref_id uuid, user_id uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create table public.held_sales (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  user_id uuid not null references public.profiles(id) default auth.uid(),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

-- ---------- Registro de actividad (solo agregar) ----------
create table public.audit_log (
  id bigint generated always as identity primary key,
  company_id uuid references public.companies(id),
  user_id uuid references public.profiles(id) default auth.uid(),
  action text not null check (length(action) <= 500),
  created_at timestamptz not null default now()
);

-- ---------- Índices ----------
create index on public.products(company_id);       create index on public.customers(company_id);
create index on public.suppliers(company_id);      create index on public.shifts(company_id, status);
create index on public.sales(company_id, created_at desc); create index on public.sale_items(sale_id);
create index on public.payments(sale_id);          create index on public.payments(company_id, verified);
create index on public.credit_notes(company_id, created_at desc); create index on public.credit_note_items(credit_note_id);
create index on public.receipts(company_id, customer_id); create index on public.purchases(company_id, created_at desc);
create index on public.purchase_items(purchase_id); create index on public.expenses(company_id, created_at desc);
create index on public.stock_moves(company_id, product_id); create index on public.audit_log(company_id, created_at desc);
create index on public.held_sales(company_id, user_id);

-- ---------- Seguridad: RLS en todas las tablas ----------
do $$ declare t text; begin
  foreach t in array array['companies','profiles','products','customers','suppliers','shifts','sales','sale_items','payments',
    'credit_notes','credit_note_items','receipts','purchases','purchase_items','expenses','stock_moves','held_sales','audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop; end $$;

-- Lectura: miembros del comercio ven lo suyo; el super admin ve todo.
create policy companies_read on public.companies for select to authenticated using (id = public.my_company() or public.is_super());
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_super() or (company_id = public.my_company() and public.is_admin()));
do $$ declare t text; begin
  foreach t in array array['products','customers','suppliers','sales','sale_items','payments','credit_notes','credit_note_items','receipts'] loop
    execute format('create policy %I on public.%I for select to authenticated using (company_id = public.my_company() or public.is_super())', t||'_read', t);
  end loop;
  -- solo administrador (y super): compras, gastos, movimientos, registro
  foreach t in array array['purchases','purchase_items','expenses','stock_moves','audit_log'] loop
    execute format('create policy %I on public.%I for select to authenticated using ((company_id = public.my_company() and public.is_admin()) or public.is_super())', t||'_read', t);
  end loop; end $$;
create policy shifts_read on public.shifts for select to authenticated
  using ((company_id = public.my_company() and (user_id = auth.uid() or public.is_admin())) or public.is_super());
create policy held_rw on public.held_sales for all to authenticated
  using (company_id = public.my_company() and user_id = auth.uid())
  with check (company_id = public.my_company() and user_id = auth.uid());

-- Escritura directa permitida solo en datos maestros (el resto, por funciones del servidor en la migración 002)
create policy products_admin_ins on public.products for insert to authenticated with check (company_id = public.my_company() and public.is_admin());
create policy products_admin_upd on public.products for update to authenticated using (company_id = public.my_company() and public.is_admin()) with check (company_id = public.my_company());
create policy suppliers_admin_ins on public.suppliers for insert to authenticated with check (company_id = public.my_company() and public.is_admin());
create policy suppliers_admin_upd on public.suppliers for update to authenticated using (company_id = public.my_company() and public.is_admin()) with check (company_id = public.my_company());
create policy customers_ins on public.customers for insert to authenticated with check (company_id = public.my_company() and credit_limit = 0 or (company_id = public.my_company() and public.is_admin()));
create policy customers_admin_upd on public.customers for update to authenticated using (company_id = public.my_company() and public.is_admin()) with check (company_id = public.my_company());
create policy audit_ins on public.audit_log for insert to authenticated with check (company_id is not distinct from public.my_company() and user_id = auth.uid());

-- Permisos de tabla explícitos (el proyecto no los concede automáticamente)
grant select on all tables in schema public to authenticated;
grant insert, update on public.suppliers to authenticated;
grant insert on public.customers to authenticated;
grant update (name, doc, phone, price_list, credit_limit) on public.customers to authenticated;
grant insert, update, delete on public.held_sales to authenticated;
grant insert (company_id, action) on public.audit_log to authenticated;
-- el vendedor no puede leer costos: se le ofrece una vista sin la columna cost
revoke select on public.products from authenticated;
grant select (id, company_id, code, barcode, name, category, unit, prices, taxable, stock, min_stock, active, created_at) on public.products to authenticated;
create or replace function public.product_costs() returns table(id uuid, cost bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, p.cost from public.products p where (p.company_id = public.my_company() and public.is_admin()) or public.is_super()
$$;
revoke all on function public.product_costs() from public, anon; grant execute on function public.product_costs() to authenticated;
grant insert (company_id, code, barcode, name, category, unit, cost, prices, taxable, stock, min_stock, active) on public.products to authenticated;
grant update (code, barcode, name, category, unit, cost, prices, taxable, min_stock, active) on public.products to authenticated;

commit;
