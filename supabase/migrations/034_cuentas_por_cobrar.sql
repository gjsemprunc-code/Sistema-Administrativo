-- 034 · Fase 2, paso 2: cuentas por cobrar con plazo y vencimientos.
-- · Cada cliente tiene días de crédito (0 = sin plazo, como hasta ahora). Cada venta a crédito guarda su vencimiento
--   (fecha de la venta + días del cliente en ese momento).
-- · Los abonos (y las devoluciones de ventas a crédito, que entran como abono "saldo") pagan primero lo más antiguo.
-- · Vender a crédito a un cliente con deuda vencida (más los días de gracia del comercio) lo autoriza un supervisor o el
--   administrador, igual que el crédito sobre el límite. Las ventas al contado nunca se bloquean.

alter table public.customers add column if not exists credit_days int not null default 0 check (credit_days between 0 and 365);
alter table public.companies add column if not exists credit_grace int not null default 0 check (credit_grace between 0 and 90);
alter table public.sales add column if not exists due_date date;
-- se edita desde la ficha del cliente (la política de actualización ya limita a administrador y supervisor)
grant update (credit_days) on public.customers to authenticated;

-- fecha local del comercio (Venezuela o Chile)
create or replace function public._local_date(p_company uuid, p_at timestamptz) returns date
language sql stable set search_path = '' as $$
  select (p_at at time zone case (select country from public.companies where id = p_company) when 'CL' then 'America/Santiago' else 'America/Caracas' end)::date
$$;

-- el vencimiento se fija al registrar el pago a crédito de la venta
create or replace function public._sale_due() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.method = 'credito' then
    update public.sales s set due_date = public._local_date(s.company_id, s.created_at) + k.credit_days
      from public.customers k where s.id = new.sale_id and k.id = s.customer_id and k.credit_days > 0 and s.due_date is null;
  end if;
  return null;
end $$;
drop trigger if exists payments_due on public.payments;
create trigger payments_due after insert on public.payments for each row execute function public._sale_due();

-- ventas a crédito de un cliente con lo que falta pagar de cada una (abonos aplicados de la más antigua a la más nueva)
create or replace function public._customer_open(p_customer uuid)
returns table (sale_id uuid, number text, created_at timestamptz, due_date date, amount bigint, pending bigint)
language sql stable security definer set search_path = '' as $$
  with cs as (
    select s.id, s.number, s.created_at, s.due_date, sum(p.usd)::bigint amt
      from public.sales s join public.payments p on p.sale_id = s.id and p.method = 'credito'
     where s.customer_id = p_customer group by s.id),
  paid as (select coalesce(sum(r.usd), 0) tot from public.receipts r where r.customer_id = p_customer),
  x as (select cs.*, sum(cs.amt) over (order by cs.created_at, cs.id) cum from cs)
  select x.id, x.number, x.created_at, x.due_date, x.amt, greatest(0, least(x.amt, x.cum - paid.tot))::bigint
    from x, paid
$$;

-- resumen: saldo, vencido (con días de gracia), desde cuándo y por antigüedad
create or replace function public._customer_aging(p_customer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with k as (select c.company_id, co.credit_grace g, public._local_date(c.company_id, now()) hoy
               from public.customers c join public.companies co on co.id = c.company_id where c.id = p_customer),
  o as (select op.*, k.hoy - op.due_date late, k.g from public._customer_open(p_customer) op, k where op.pending > 0)
  select jsonb_build_object(
    'overdue', coalesce((select sum(pending) from o where late > g), 0),
    'oldest_due', (select min(due_date) from o where late > g),
    'por_vencer', coalesce((select sum(pending) from o where due_date is null or late <= 0), 0),
    'd1_30', coalesce((select sum(pending) from o where late between 1 and 30), 0),
    'd31_60', coalesce((select sum(pending) from o where late between 31 and 60), 0),
    'd61_90', coalesce((select sum(pending) from o where late between 61 and 90), 0),
    'd90', coalesce((select sum(pending) from o where late > 90), 0))
$$;
create or replace function public._customer_overdue(p_customer uuid) returns bigint
language sql stable security definer set search_path = '' as $$ select (public._customer_aging(p_customer)->>'overdue')::bigint $$;

-- ficha del cliente: saldo, vencido y ventas pendientes con su vencimiento
create or replace function public.customer_aging(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  /*menu*/ if not public.has_any(array['vender','clientes']) then raise exception 'No tienes permiso para esta acción'; end if;
  if not exists (select 1 from public.customers c where c.id = p_customer and c.company_id = public.my_company()) then raise exception 'Cliente no encontrado'; end if;
  return public._customer_aging(p_customer) || jsonb_build_object('balance', public._customer_balance(p_customer),
    'grace', (select credit_grace from public.companies where id = public.my_company()),
    'sales', coalesce((select jsonb_agg(jsonb_build_object('number', o.number, 'created_at', o.created_at, 'due_date', o.due_date, 'amount', o.amount, 'pending', o.pending)
                         order by o.created_at) from public._customer_open(p_customer) o where o.pending > 0), '[]'));
end $$;

-- deuda vencida de cada cliente con saldo (lista de Clientes y aviso de Inicio)
create or replace function public.customer_overdues() returns table (customer_id uuid, overdue bigint, oldest_due date)
language sql stable security definer set search_path = '' as $$
  select c.id, (a->>'overdue')::bigint, (a->>'oldest_due')::date
    from public.customers c, lateral (select public._customer_aging(c.id) a) x
   where c.company_id = public.my_company() and public.has_any(array['clientes','inicio']) and public.has_role(array['admin','supervisor'])
     and public._customer_balance(c.id) > 0 and (a->>'overdue')::bigint > 0
$$;

-- días de gracia del comercio (solo el administrador)
create or replace function public.set_credit_grace(p_days int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); v_old int;
begin
  /*menu*/ if not public.has_any(array['config']) then raise exception 'No tienes permiso para esta acción'; end if;
  if v_c is null or not public.has_role(array['admin']) then raise exception 'No tienes permiso para esta acción'; end if;
  if p_days is null or p_days not between 0 and 90 then raise exception 'Los días de gracia van de 0 a 90'; end if;
  select credit_grace into v_old from public.companies where id = v_c;
  update public.companies set credit_grace = p_days where id = v_c;
  if v_old <> p_days then perform public._log(v_c, 'Cambió los días de gracia de cuentas por cobrar de ' || v_old || ' a ' || p_days); end if;
end $$;

-- el vendedor crea clientes sin límite ni plazo; el registro de cambios incluye los días de crédito
do $$
declare q text; w text;
begin
  select pg_get_expr(polwithcheck, polrelid) into w from pg_policy where polrelid = 'public.customers'::regclass and polname = 'customers_ins';
  if w !~ '\(credit_limit = 0\)' then raise exception 'customers_ins: no se pudo adaptar'; end if;
  execute 'alter policy customers_ins on public.customers with check (' || replace(w, '(credit_limit = 0)', '(credit_limit = 0) AND (credit_days = 0)') || ')';
end $$;

create or replace function public._audit_customers() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d jsonb := public._diff(jsonb_build_object('limite_credito', old.credit_limit, 'lista_de_precios', old.price_list, 'dias_credito', old.credit_days),
                                jsonb_build_object('limite_credito', new.credit_limit, 'lista_de_precios', new.price_list, 'dias_credito', new.credit_days));
begin
  if d <> '{}' then
    perform public._audit(new.company_id, 'cliente', new.id,
      'Cambió ' || (select string_agg(public._label(k), ', ' order by k) from jsonb_object_keys(d) k) || ' del cliente ' || new.name, d);
  end if;
  return null;
end $$;

create or replace function public._label(k text) returns text
language sql immutable set search_path = '' as $$
  select case k when 'descuento_maximo' then 'descuento máximo' when 'limite_credito' then 'límite de crédito'
    when 'razon_social' then 'razón social' when 'emision_fiscal' then 'emisión fiscal' when 'pais' then 'país'
    when 'menus' then 'menús' when 'codigo' then 'código' when 'tasa_automatica' then 'tasa automática'
    when 'igtf_tasa' then 'tasa del IGTF' when 'iva' then 'IVA' when 'igtf' then 'IGTF' when 'rif' then 'RIF/RUT'
    when 'dias_credito' then 'días de crédito'
    else replace(k, '_', ' ') end
$$;

do $$
declare d text;
begin
  -- venta a crédito con deuda vencida: la autoriza un supervisor o el administrador
  d := pg_get_functiondef('public.register_sale(jsonb)'::regprocedure);
  d := replace(d, $r$  if v_credit > 0 and v_cust.credit_limit > 0 and public._customer_balance(v_cust.id) + v_credit > v_cust.credit_limit
     and (public.has_role$r$, $r$  if v_credit > 0 and public._customer_overdue(v_cust.id) > 0 then
    if public.has_role(array['admin','supervisor']) or public._authorizer(v_c, p->>'auth_username', p->>'auth_password') is not null then
      perform public._log(v_c, 'Venta a crédito a ' || v_cust.name || ' con deuda vencida de $' || to_char(public._customer_overdue(v_cust.id) / 100.0, 'FM999G999G990D00') || ' autorizada por '
        || coalesce((select username from public.profiles where id = public._authorizer(v_c, p->>'auth_username', p->>'auth_password')), (select username from public.profiles where id = auth.uid())));
    elsif nullif(p->>'auth_username', '') is not null then
      perform public._log(v_c, 'Intento fallido de autorizar crédito con deuda vencida a ' || v_cust.name);
      raise exception 'Usuario o contraseña de administrador o supervisor incorrectos';
    else
      raise exception '% tiene deuda vencida de $% desde el %. Para venderle a crédito, un supervisor o administrador debe autorizar',
        v_cust.name, to_char(public._customer_overdue(v_cust.id) / 100.0, 'FM999G999G990D00'), to_char((public._customer_aging(v_cust.id)->>'oldest_due')::date, 'DD/MM/YYYY');
    end if;
  end if;
  if v_credit > 0 and v_cust.credit_limit > 0 and public._customer_balance(v_cust.id) + v_credit > v_cust.credit_limit
     and (public.has_role$r$);
  if d !~ 'deuda vencida de \$% desde' then raise exception 'register_sale: no se pudo adaptar'; end if;
  execute d;

  -- reporte de cuentas por cobrar: antigüedad de la deuda de cada cliente
  d := pg_get_functiondef('public.report_now()'::regprocedure);
  d := replace(d, $r$'balance', public._customer_balance(k.id))$r$, $r$'balance', public._customer_balance(k.id), 'credit_days', k.credit_days) || public._customer_aging(k.id)$r$);
  if d !~ '_customer_aging' then raise exception 'report_now: no se pudo adaptar'; end if;
  execute d;
end $$;

revoke all on function public._local_date(uuid, timestamptz), public._sale_due(), public._customer_open(uuid), public._customer_aging(uuid),
  public._customer_overdue(uuid) from public, anon, authenticated;
revoke all on function public.customer_aging(uuid), public.set_credit_grace(int), public.customer_overdues() from public, anon;
grant execute on function public.customer_aging(uuid), public.set_credit_grace(int), public.customer_overdues() to authenticated;
