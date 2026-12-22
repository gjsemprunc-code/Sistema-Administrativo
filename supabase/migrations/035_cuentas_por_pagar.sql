-- 035 · Fase 2, paso 3: cuentas por pagar a proveedores.
-- · Cada proveedor tiene días de plazo (0 = al contado). Cada compra guarda su vencimiento (fecha + plazo, o el que se
--   indique al registrarla) y cuánto se ha pagado; estado pendiente, parcial o pagada.
-- · Pagos parciales con método del catálogo del comercio, referencia y tasa usada. No se puede pagar de más.
-- · Si el pago sale del efectivo del turno, se registra además un retiro en el turno abierto para que la caja cuadre.
-- · Registran pagos el administrador y compras.

alter table public.suppliers add column if not exists credit_days int not null default 0 check (credit_days between 0 and 365);
grant update (credit_days) on public.suppliers to authenticated;

alter table public.purchases add column if not exists due_date date;
alter table public.purchases add column if not exists paid bigint not null default 0 check (paid >= 0);
alter table public.purchases drop constraint if exists purchases_status_check;
alter table public.purchases add constraint purchases_status_check check (status in ('pendiente','parcial','pagada'));
update public.purchases set paid = total where status = 'pagada' and paid = 0;

create table if not exists public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  purchase_id uuid not null references public.purchases(id),
  user_id uuid not null references public.profiles(id),
  method text,                                 -- tipo (usd, ves, pm, pos, zelle); null = marcada como pagada sin detalle
  method_id uuid references public.payment_methods(id),
  amount_native numeric(16,2) not null check (amount_native > 0),
  usd bigint not null check (usd > 0),         -- monto aplicado a la deuda (centavos de la moneda base)
  rate numeric(16,4),
  reference text check (reference is null or length(reference) <= 60),
  expense_id uuid references public.expenses(id),
  created_at timestamptz not null default now()
);
create index if not exists supplier_payments_purchase on public.supplier_payments(purchase_id);
create index if not exists supplier_payments_company on public.supplier_payments(company_id, created_at desc);
create index if not exists supplier_payments_user on public.supplier_payments(user_id);
create index if not exists supplier_payments_method on public.supplier_payments(method_id);
create index if not exists supplier_payments_expense on public.supplier_payments(expense_id);
alter table public.supplier_payments enable row level security;
revoke all on public.supplier_payments from anon, authenticated;
grant select on public.supplier_payments to authenticated;
create policy supplier_payments_read on public.supplier_payments for select to authenticated using (
  (company_id = (select public.my_company()) and (select public.has_role(array['admin','compras'])) and (select public.has_menu('compras'))) or (select public.is_super()));

-- registrar compra: vencimiento (indicado o por el plazo del proveedor) y lo pagado
do $$
declare d text;
begin
  d := pg_get_functiondef('public.register_purchase(jsonb)'::regprocedure);
  d := replace(d, $r$  update public.purchases set total = v_total where id = v_id;$r$,
    $r$  if nullif(p->>'due_date', '') is not null and (p->>'due_date')::date < public._local_date(v_c, now()) - 365 then raise exception 'Fecha de vencimiento inválida'; end if;
  update public.purchases pu set total = v_total, paid = case when pu.status = 'pagada' then v_total else 0 end,
    due_date = case when pu.status = 'pagada' then null
                    else coalesce(nullif(p->>'due_date', '')::date,
                                  (select public._local_date(v_c, now()) + s.credit_days from public.suppliers s where s.id = pu.supplier_id and s.credit_days > 0)) end
   where pu.id = v_id;$r$);
  if d !~ 'credit_days' then raise exception 'register_purchase: no se pudo adaptar'; end if;
  execute d;
end $$;

-- pago (parcial o total) de una compra
create or replace function public.pay_purchase(p_purchase uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); co public.companies; pu public.purchases; v_pm public.payment_methods; v_amt numeric := round((p->>'amount_native')::numeric, 2);
  v_usd bigint; v_due bigint; v_shift uuid; v_exp uuid; v_cash numeric; v_ref text := nullif(trim(coalesce(p->>'reference', '')), ''); v_sup text;
begin
  if not public.has_role(array['admin','compras']) or not public.has_menu('compras') then raise exception 'No tienes permiso para esta acción'; end if;
  select * into pu from public.purchases where id = p_purchase and company_id = v_c for update;
  if pu.id is null then raise exception 'Compra no encontrada'; end if;
  if pu.status = 'pagada' then raise exception 'La compra % ya está pagada', pu.number; end if;
  v_pm := public._pm_pick(v_c, nullif(p->>'method_id', '')::uuid, p->>'method', false);
  if v_pm.kind = 'credito' or v_amt is null or v_amt <= 0 then raise exception 'Monto inválido'; end if;
  if v_pm.need_ref and length(coalesce(v_ref, '')) < 4 then raise exception 'Escribe la referencia del pago (mínimo 4 caracteres)'; end if;
  select * into co from public.companies where id = v_c;
  v_usd := case when v_pm.kind in ('usd','zelle') then round(v_amt * 100) else round(v_amt / co.rate * 100) end;
  v_due := pu.total - pu.paid;
  if v_usd > v_due + 1 then raise exception 'El pago supera el saldo de la compra % ($%)', pu.number, to_char(v_due / 100.0, 'FM999G999G990D00'); end if;
  v_usd := least(v_usd, v_due);
  select name into v_sup from public.suppliers where id = pu.supplier_id;
  -- pagado con el efectivo del turno: retiro en la caja para que cuadre
  if coalesce((p->>'from_shift')::boolean, false) then
    if v_pm.kind not in ('usd','ves') then raise exception 'Solo los pagos en efectivo salen de la caja del turno'; end if;
    select id into v_shift from public.shifts where company_id = v_c and user_id = auth.uid() and status = 'abierto';
    if v_shift is null then raise exception 'No tienes un turno abierto: desmarca «Salió del efectivo de mi turno»'; end if;
    v_cash := (public.shift_expected(v_shift)->>v_pm.kind)::numeric;
    if v_amt > v_cash + 0.01 then raise exception 'No hay suficiente efectivo en caja (%)', v_cash; end if;
    insert into public.expenses (company_id, kind, category, description, method, method_id, amount_native, usd, user_id, shift_id)
    values (v_c, 'retiro', 'Pago a proveedor', 'Pago de la compra ' || pu.number || ' a ' || v_sup, v_pm.kind, v_pm.id, v_amt, v_usd, auth.uid(), v_shift)
    returning id into v_exp;
  end if;
  insert into public.supplier_payments (company_id, purchase_id, user_id, method, method_id, amount_native, usd, rate, reference, expense_id)
  values (v_c, pu.id, auth.uid(), v_pm.kind, v_pm.id, v_amt, v_usd, case when v_pm.kind in ('usd','zelle') then null else co.rate end, v_ref, v_exp);
  update public.purchases set paid = paid + v_usd, status = case when paid + v_usd >= total then 'pagada' else 'parcial' end where id = pu.id returning * into pu;
  perform public._log(v_c, 'Pagó $' || to_char(v_usd / 100.0, 'FM999G999G990D00') || ' de la compra ' || pu.number || ' a ' || v_sup || ' (' || v_pm.name
    || coalesce(', ref. ' || v_ref, '') || case when v_exp is not null then ', del efectivo del turno' else '' end || ')'
    || case when pu.status = 'pagada' then ' · quedó pagada' else ' · saldo $' || to_char((pu.total - pu.paid) / 100.0, 'FM999G999G990D00') end);
  return jsonb_build_object('status', pu.status, 'paid', pu.paid, 'balance', pu.total - pu.paid);
end $$;

-- marcar como pagada: registra un pago por todo el saldo, sin detalle del método
create or replace function public.mark_purchase_paid(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare pu public.purchases;
begin
  if not public.has_role(array['admin','compras']) or not public.has_menu('compras') then raise exception 'No tienes permiso para esta acción'; end if;
  select * into pu from public.purchases where id = p_id and company_id = public.my_company() and status <> 'pagada' for update;
  if pu.id is null then raise exception 'Compra no encontrada o ya pagada'; end if;
  if pu.total > pu.paid then
    insert into public.supplier_payments (company_id, purchase_id, user_id, method, amount_native, usd)
    values (pu.company_id, pu.id, auth.uid(), null, (pu.total - pu.paid) / 100.0, pu.total - pu.paid);
  end if;
  update public.purchases set paid = total, status = 'pagada' where id = pu.id;
  perform public._log(pu.company_id, 'Marcó como pagada la compra ' || pu.number || case when pu.paid > 0 then ' (pagó el saldo de $' || to_char((pu.total - pu.paid) / 100.0, 'FM999G999G990D00') || ')' else '' end);
end $$;

revoke all on function public.pay_purchase(uuid, jsonb) from public, anon;
grant execute on function public.pay_purchase(uuid, jsonb) to authenticated;
