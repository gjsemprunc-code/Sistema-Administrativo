-- 029 · Catálogo de métodos de pago por comercio (Fase 1, paso 4)
-- Cada comercio tiene su lista de métodos (nombre, orden, activo, pide referencia). Cada método pertenece a un TIPO fijo
-- que decide la moneda, el IGTF y cómo se cuadra en caja; los tipos son los códigos de siempre:
--   usd = efectivo en divisa (en Chile, efectivo en pesos) · ves = efectivo en bolívares · pm = transferencia o pago móvil
--   pos = tarjeta · zelle = divisa digital (Zelle, Binance…) · credito = crédito de la casa
-- payments, receipts y expenses guardan el tipo (method, como antes) y además el método exacto (method_id).
-- Los registros anteriores quedan con method_id vacío y se leen como el primer método de su tipo.

create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 40),
  kind text not null check (kind in ('usd','ves','pm','pos','zelle','credito')),
  need_ref boolean not null default false,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists payment_methods_name on public.payment_methods (company_id, lower(trim(name)));
create unique index if not exists payment_methods_one_credit on public.payment_methods (company_id) where kind = 'credito';
alter table public.payment_methods enable row level security;
drop policy if exists payment_methods_read on public.payment_methods;
create policy payment_methods_read on public.payment_methods for select to authenticated
  using (company_id = public.my_company() or public.is_super());
revoke all on public.payment_methods from anon, authenticated;
grant select on public.payment_methods to authenticated;

alter table public.payments add column if not exists method_id uuid references public.payment_methods(id);
alter table public.receipts add column if not exists method_id uuid references public.payment_methods(id);
alter table public.expenses add column if not exists method_id uuid references public.payment_methods(id);

-- lista inicial según el país
create or replace function public._seed_payment_methods(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_country text;
begin
  select country into v_country from public.companies where id = p_company;
  if exists (select 1 from public.payment_methods where company_id = p_company) then return; end if;
  insert into public.payment_methods (company_id, name, kind, need_ref, sort)
  select p_company, x.n, x.k, x.r, x.o from (values
    ('VE','Efectivo $','usd',false,1), ('VE','Efectivo Bs','ves',false,2), ('VE','Pago Móvil','pm',true,3),
    ('VE','Punto de venta','pos',false,4), ('VE','Zelle','zelle',true,5), ('VE','Crédito','credito',false,6),
    ('CL','Efectivo','usd',false,1), ('CL','Transferencia','pm',false,2), ('CL','Tarjeta de débito','pos',false,3),
    ('CL','Tarjeta de crédito','pos',false,4), ('CL','Crédito de la casa','credito',false,5)
  ) as x(c, n, k, r, o) where x.c = coalesce(v_country, 'VE');
end $$;

select public._seed_payment_methods(id) from public.companies;

create or replace function public._companies_seed_pm() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- al crear el comercio, o si cambia de país antes de su primera venta
  if tg_op = 'UPDATE' then
    if new.country is not distinct from old.country or exists (select 1 from public.sales where company_id = new.id) then return new; end if;
    delete from public.payment_methods where company_id = new.id;
  end if;
  perform public._seed_payment_methods(new.id);
  return new;
end $$;
drop trigger if exists companies_seed_pm on public.companies;
create trigger companies_seed_pm after insert or update of country on public.companies
  for each row execute function public._companies_seed_pm();

-- método por omisión de un tipo (para registros anteriores al catálogo)
create or replace function public._pm_default(p_company uuid, p_kind text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.payment_methods where company_id = p_company and kind = p_kind order by active desc, sort, created_at limit 1
$$;

-- método a usar: por id (del catálogo del comercio) o, si la aplicación envía solo el tipo, el primero de ese tipo.
-- p_old: la operación se hizo antes (venta sin conexión), así que se acepta aunque el método se haya desactivado después.
create or replace function public._pm_pick(p_company uuid, p_id uuid, p_kind text, p_old boolean) returns public.payment_methods
language plpgsql stable security definer set search_path = '' as $$
declare r public.payment_methods;
begin
  if p_id is not null then select * into r from public.payment_methods where id = p_id and company_id = p_company;
  else select * into r from public.payment_methods where company_id = p_company and kind = p_kind order by active desc, sort, created_at limit 1;
  end if;
  if r.id is null or (not r.active and not p_old) then raise exception 'Medio de pago no disponible'; end if;
  return r;
end $$;

-- ventas: el método se resuelve contra el catálogo; la referencia la exige el método (need_ref)
do $mig$
declare d text; n int;
begin
  d := pg_get_functiondef('public.register_sale(jsonb)'::regprocedure);
  n := length(d);
  d := replace(d, 'pay jsonb; v_m text;', 'pay jsonb; v_m text; v_pm public.payment_methods;');
  d := replace(d, $r$v_m := pay->>'method'; v_native$r$,
    $r$v_pm := public._pm_pick(v_c, nullif(pay->>'method_id','')::uuid, pay->>'method', v_at < now() - interval '2 minutes'); v_m := v_pm.kind; v_native$r$);
  d := replace(d, $r$if v_m in ('pm','zelle') and co.country <> 'CL' and length($r$, $r$if v_pm.need_ref and length($r$);
  d := replace(d, $r$jsonb_build_object('method', v_m, 'amount_native'$r$, $r$jsonb_build_object('method', v_m, 'method_id', v_pm.id, 'amount_native'$r$);
  d := replace(d, 'insert into public.payments (sale_id, company_id, method, amount_native', 'insert into public.payments (sale_id, company_id, method, method_id, amount_native');
  d := replace(d, $r$x->>'method', (x->>'amount_native')$r$, $r$x->>'method', (x->>'method_id')::uuid, (x->>'amount_native')$r$);
  if (select count(*) from regexp_matches(d, 'v_pm', 'g')) <> 5 or d !~ 'method_id, amount_native' or d !~ '\(x->>''method_id''\)::uuid' then
    raise exception 'register_sale: no se pudo adaptar (revisar la migración)'; end if;
  execute d;

  -- abonos: p_method acepta el tipo (aplicación anterior) o el id del método
  d := pg_get_functiondef('public.register_receipt(uuid,text,numeric)'::regprocedure);
  d := replace(d, 'k public.customers;', 'k public.customers; v_pm public.payment_methods;');
  d := replace(d, $r$if p_method not in ('usd','ves','pm','pos','zelle') or p_amount$r$,
    $r$v_pm := public._pm_pick(v_c, case when p_method ~ '^[0-9a-f-]{36}$' then p_method::uuid end, p_method, false);
  if v_pm.kind = 'credito' or p_amount$r$);
  d := replace(d, $r$case when p_method in ('usd','zelle')$r$, $r$case when v_pm.kind in ('usd','zelle')$r$);
  d := replace(d, $r$shift_id, method, amount_native, usd) values (v_c, k.id, auth.uid(), v_shift, p_method,$r$,
    $r$shift_id, method, method_id, amount_native, usd) values (v_c, k.id, auth.uid(), v_shift, v_pm.kind, v_pm.id,$r$);
  if (select count(*) from regexp_matches(d, 'v_pm', 'g')) <> 6 then raise exception 'register_receipt: no se pudo adaptar'; end if;
  execute d;

  -- gastos y retiros
  d := pg_get_functiondef('public.register_expense(jsonb)'::regprocedure);
  d := replace(d, $r$v_m text := p->>'method';$r$, 'v_m text; v_pm public.payment_methods;');
  d := replace(d, $r$if v_m not in ('usd','ves','pm','pos','zelle') or v_amt$r$,
    $r$v_pm := public._pm_pick(v_c, nullif(p->>'method_id','')::uuid, p->>'method', false); v_m := v_pm.kind;
  if v_m = 'credito' or v_amt$r$);
  d := replace(d, 'description, method, amount_native, usd, user_id, shift_id)', 'description, method, method_id, amount_native, usd, user_id, shift_id)');
  d := replace(d, 'trim(p->>''description''), v_m, v_amt,', 'trim(p->>''description''), v_m, v_pm.id, v_amt,');
  d := replace(d, $r$' (' || v_m || ')$r$, $r$' (' || v_pm.name || ')$r$);
  if (select count(*) from regexp_matches(d, 'v_pm', 'g')) <> 5 then raise exception 'register_expense: no se pudo adaptar'; end if;
  execute d;

  -- cierre: guarda también lo contado por método
  d := pg_get_functiondef('public._close_shift(uuid,jsonb,uuid)'::regprocedure);
  d := replace(d, $r$'zelle', coalesce((p_counted->>'zelle')::numeric, (e->>'zelle')::numeric))$r$,
    $r$'zelle', coalesce((p_counted->>'zelle')::numeric, (e->>'zelle')::numeric))
      || jsonb_build_object('metodos', coalesce(e->'metodos', '{}'::jsonb) || case when jsonb_typeof(p_counted->'metodos') = 'object' then p_counted->'metodos' else '{}'::jsonb end)$r$);
  if d !~ '''metodos''' then raise exception '_close_shift: no se pudo adaptar'; end if;
  execute d;

  -- esperado del turno: se agrega el detalle por método (transferencias, tarjetas y divisas digitales)
  d := pg_get_functiondef('public.shift_expected(uuid)'::regprocedure);
  d := replace(d, 'declare s public.shifts; e jsonb;', 'declare s public.shifts; e jsonb; dm jsonb;');
  d := replace(d, $r$  select jsonb_object_agg(method, round(amount, 2)) into e from t;
  return e;$r$, $r$  select jsonb_object_agg(method, round(amount, 2)) into e from t;
  select coalesce(jsonb_object_agg(mid, round(amt, 2)), '{}'::jsonb) into dm from (
    select mid, sum(amt) amt from (
      select coalesce(p.method_id, public._pm_default(s.company_id, p.method)) mid, p.amount_native amt
        from public.payments p join public.sales x on x.id = p.sale_id where x.shift_id = s.id and p.method in ('pm','pos','zelle')
      union all select coalesce(r.method_id, public._pm_default(s.company_id, r.method)), r.amount_native
        from public.receipts r where r.shift_id = s.id and r.method in ('pm','pos','zelle')
      union all select coalesce(x.method_id, public._pm_default(s.company_id, x.method)), -x.amount_native
        from public.expenses x where x.shift_id = s.id and x.method in ('pm','pos','zelle')
      union all select public._pm_default(s.company_id, n.refund_method), -n.refund_native
        from public.credit_notes n where n.shift_id = s.id and n.refund_method in ('pm','pos','zelle')
    ) q where mid is not null group by mid) z;
  return e || jsonb_build_object('metodos', dm);$r$);
  if d !~ 'dm jsonb' or d !~ '''metodos''' then raise exception 'shift_expected: no se pudo adaptar'; end if;
  execute d;

  -- reportes: el detalle de pagos incluye el método exacto
  d := pg_get_functiondef('public.report_range(timestamptz,timestamptz)'::regprocedure);
  d := replace(d, $r$jsonb_build_object('method', y.method, 'amount_native'$r$, $r$jsonb_build_object('method', y.method, 'method_id', y.method_id, 'amount_native'$r$);
  if d !~ 'y.method_id' then raise exception 'report_range: no se pudo adaptar'; end if;
  execute d;
end $mig$;

-- administrar el catálogo (administrador con acceso a Configuración)
create or replace function public.save_payment_method(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); co public.companies; old public.payment_methods; r public.payment_methods;
  v_name text := trim(coalesce(p->>'name', '')); v_kind text := p->>'kind'; v_id uuid := nullif(p->>'id','')::uuid;
begin
  if v_c is null or not public.is_admin() or not public.has_menu('config') then raise exception 'No tienes permiso para esta acción'; end if;
  select * into co from public.companies where id = v_c;
  if length(v_name) < 2 or length(v_name) > 40 then raise exception 'El nombre debe tener entre 2 y 40 caracteres'; end if;
  if v_id is not null then
    select * into old from public.payment_methods where id = v_id and company_id = v_c;
    if old.id is null then raise exception 'Método no encontrado'; end if;
    v_kind := coalesce(v_kind, old.kind);
    if v_kind <> old.kind and (exists (select 1 from public.payments where method_id = v_id) or exists (select 1 from public.receipts where method_id = v_id)
        or exists (select 1 from public.expenses where method_id = v_id)) then
      raise exception 'Este método ya tiene movimientos: no se puede cambiar su tipo. Crea uno nuevo y desactiva este.'; end if;
  end if;
  if v_kind is null or v_kind not in ('usd','ves','pm','pos','zelle','credito') then raise exception 'Tipo de método inválido'; end if;
  if co.country = 'CL' and v_kind in ('ves','zelle') then raise exception 'Ese tipo de método no está disponible en Chile'; end if;
  if exists (select 1 from public.payment_methods where company_id = v_c and lower(trim(name)) = lower(v_name) and id is distinct from v_id) then
    raise exception 'Ya existe un método con ese nombre'; end if;
  if v_kind = 'credito' and exists (select 1 from public.payment_methods where company_id = v_c and kind = 'credito' and id is distinct from v_id) then
    raise exception 'Solo puede haber un método de crédito de la casa'; end if;
  if v_id is null then
    insert into public.payment_methods (company_id, name, kind, need_ref, active, sort)
    values (v_c, v_name, v_kind, coalesce((p->>'need_ref')::boolean, false), coalesce((p->>'active')::boolean, true),
            coalesce((p->>'sort')::int, (select coalesce(max(sort), 0) + 1 from public.payment_methods where company_id = v_c)))
    returning * into r;
    perform public._audit(v_c, 'metodo_pago', r.id, 'Creó el método de pago ' || r.name,
      jsonb_build_object('tipo', r.kind, 'pide_referencia', r.need_ref));
  else
    update public.payment_methods set name = v_name, kind = v_kind, need_ref = coalesce((p->>'need_ref')::boolean, old.need_ref),
      active = coalesce((p->>'active')::boolean, old.active), sort = coalesce((p->>'sort')::int, old.sort)
    where id = v_id returning * into r;
    if (select count(*) from public.payment_methods where company_id = v_c and active) = 0 then raise exception 'Debe quedar al menos un método activo'; end if;
    if row(old.name, old.kind, old.need_ref, old.active) is distinct from row(r.name, r.kind, r.need_ref, r.active) then
      perform public._audit(v_c, 'metodo_pago', r.id, 'Cambió el método de pago ' || r.name,
        public._diff(jsonb_build_object('nombre', old.name, 'tipo', old.kind, 'pide_referencia', old.need_ref, 'activo', old.active),
                     jsonb_build_object('nombre', r.name, 'tipo', r.kind, 'pide_referencia', r.need_ref, 'activo', r.active)));
    end if;
  end if;
  return r.id;
end $$;

revoke all on function public._seed_payment_methods(uuid), public._companies_seed_pm(), public._pm_default(uuid, text),
  public._pm_pick(uuid, uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.save_payment_method(jsonb) from public, anon;
grant execute on function public.save_payment_method(jsonb) to authenticated;
