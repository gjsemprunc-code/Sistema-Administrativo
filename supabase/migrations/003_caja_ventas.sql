-- =====================================================================
-- Caja Clara · Migración 003: turnos de caja y registro de ventas
-- El servidor recalcula precios, descuentos, IVA, IGTF, crédito y vuelto.
-- Mismas reglas que el demo validado con 155 pruebas.
-- =====================================================================
begin;

-- Saldo de un cliente: ventas a crédito − abonos (incluye saldo a favor por notas de crédito)
create or replace function public.customer_balance(p_customer uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(p.usd) from public.payments p join public.sales s on s.id = p.sale_id
                   where s.customer_id = p_customer and p.method = 'credito'), 0)
       - coalesce((select sum(r.usd) from public.receipts r where r.customer_id = p_customer), 0)
$$;

-- ---------- turnos ----------
create or replace function public.open_shift(p_fund_usd numeric, p_fund_ves numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); v_id uuid;
begin
  if v_c is null or public.my_role() not in ('admin','empleado') then raise exception 'No tienes permiso para esta acción'; end if;
  if exists (select 1 from public.shifts where company_id = v_c and user_id = auth.uid() and status = 'abierto') then
    raise exception 'Ya tienes un turno abierto'; end if;
  insert into public.shifts (company_id, user_id, fund_usd, fund_ves)
  values (v_c, auth.uid(), greatest(coalesce(p_fund_usd,0),0), greatest(coalesce(p_fund_ves,0),0)) returning id into v_id;
  perform public._log(v_c, 'Abrió turno de caja');
  return v_id;
end $$;

-- Lo que debería haber en cada método: fondo + cobros − vueltos − reintegros + abonos − retiros/gastos
create or replace function public.shift_expected(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.shifts; e jsonb;
begin
  select * into s from public.shifts where id = p_shift;
  if s.id is null or not ((s.company_id = public.my_company() and (s.user_id = auth.uid() or public.is_admin())) or public.is_super()) then
    raise exception 'Turno no encontrado'; end if;
  with m(method) as (values ('usd'),('ves'),('pm'),('pos'),('zelle')),
  t as (
    select m.method,
      case m.method when 'usd' then s.fund_usd when 'ves' then s.fund_ves else 0 end
      + coalesce((select sum(p.amount_native) from public.payments p join public.sales x on x.id = p.sale_id where x.shift_id = s.id and p.method = m.method), 0)
      - coalesce((select sum(case when x.change_currency = 'USD' and m.method = 'usd' then x.change_amount / 100.0
                                  when x.change_currency = 'VES' and m.method = 'ves' then round(x.change_amount / 100.0 * x.rate, 2) else 0 end)
                  from public.sales x where x.shift_id = s.id), 0)
      - coalesce((select sum(n.refund_native) from public.credit_notes n where n.shift_id = s.id and n.refund_method = m.method), 0)
      + coalesce((select sum(r.amount_native) from public.receipts r where r.shift_id = s.id and r.method = m.method), 0)
      - coalesce((select sum(x.amount_native) from public.expenses x where x.shift_id = s.id and x.method = m.method), 0) as amount
    from m)
  select jsonb_object_agg(method, round(amount, 2)) into e from t;
  return e;
end $$;

create or replace function public._close_shift(p_shift uuid, p_counted jsonb, p_by uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e jsonb := public.shift_expected(p_shift); s public.shifts; d_usd numeric; d_ves numeric;
begin
  update public.shifts set status = 'cerrado', closed_at = now(), closed_by = p_by, expected = e,
    counted = jsonb_build_object('usd', greatest(coalesce((p_counted->>'usd')::numeric, 0), 0), 'ves', greatest(coalesce((p_counted->>'ves')::numeric, 0), 0),
      'pm', coalesce((p_counted->>'pm')::numeric, (e->>'pm')::numeric), 'pos', coalesce((p_counted->>'pos')::numeric, (e->>'pos')::numeric),
      'zelle', coalesce((p_counted->>'zelle')::numeric, (e->>'zelle')::numeric))
  where id = p_shift and status = 'abierto' returning * into s;
  if s.id is null then raise exception 'El turno ya está cerrado'; end if;
  d_usd := (s.counted->>'usd')::numeric - (e->>'usd')::numeric; d_ves := (s.counted->>'ves')::numeric - (e->>'ves')::numeric;
  return jsonb_build_object('expected', e, 'counted', s.counted, 'diff_usd', d_usd, 'diff_ves', d_ves);
end $$;

create or replace function public.close_shift(p_counted jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; r jsonb;
begin
  select id into v_id from public.shifts where company_id = public.my_company() and user_id = auth.uid() and status = 'abierto';
  if v_id is null then raise exception 'No tienes un turno abierto'; end if;
  r := public._close_shift(v_id, p_counted, auth.uid());
  perform public._log(public.my_company(), 'Cerró turno · diferencia efectivo $' || (r->>'diff_usd') || ' / Bs ' || (r->>'diff_ves'));
  return r;
end $$;

create or replace function public.force_close_shift(p_shift uuid, p_counted jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.shifts; r jsonb;
begin
  select * into s from public.shifts where id = p_shift;
  if not public.is_admin() or s.company_id is distinct from public.my_company() then raise exception 'No tienes permiso para esta acción'; end if;
  if s.user_id = auth.uid() then raise exception 'Para tu propio turno usa Cerrar turno'; end if;
  r := public._close_shift(p_shift, p_counted, auth.uid());
  perform public._log(s.company_id, 'Cerró el turno de ' || (select name from public.profiles where id = s.user_id) || ' · diferencia efectivo $' || (r->>'diff_usd') || ' / Bs ' || (r->>'diff_ves'));
  return r;
end $$;

-- ---------- registro de venta ----------
-- p = { client_ref, customer_id, price_list, sale_discount, rate, created_at, change_currency,
--       items: [{product_id, qty, discount}], payments: [{method, amount_native, reference}] }
create or replace function public.register_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_c uuid := public.my_company(); co public.companies; v_shift uuid; v_sale uuid; v_num text;
  v_rate numeric; v_list text := coalesce(nullif(p->>'price_list',''), 'detal'); v_sd numeric := coalesce((p->>'sale_discount')::numeric, 0);
  v_max numeric; v_cust public.customers; it jsonb; pr public.products; v_qty numeric; v_disc numeric; v_lp bigint; v_net bigint;
  v_sub bigint := 0; v_iva bigint := 0; v_gross bigint := 0; v_total bigint; v_paid bigint := 0; v_igtf_total bigint := 0;
  pay jsonb; v_m text; v_native numeric; v_usd bigint; v_base bigint; v_igtf bigint; v_rem bigint; v_applied bigint; v_credit bigint := 0;
  v_items jsonb := '[]'; v_pays jsonb := '[]'; v_at timestamptz := coalesce((p->>'created_at')::timestamptz, now()); v_tax numeric;
begin
  if v_c is null or public.my_role() not in ('admin','empleado') then raise exception 'No tienes permiso para esta acción'; end if;
  -- idempotencia: si ya se registró esta venta (reintento al sincronizar), devolverla
  if p->>'client_ref' is not null then
    select id, number into v_sale, v_num from public.sales where client_ref = (p->>'client_ref')::uuid and company_id = v_c;
    if v_sale is not null then return jsonb_build_object('id', v_sale, 'number', v_num, 'duplicate', true); end if;
  end if;
  select * into co from public.companies where id = v_c for update;          -- serializa la numeración
  select id into v_shift from public.shifts where company_id = v_c and user_id = auth.uid() and status = 'abierto';
  if v_shift is null then raise exception 'Abre tu turno para vender'; end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'La venta no tiene productos'; end if;
  -- tasa: la del equipo (venta sin conexión) si está dentro de ±20% de la tasa vigente
  v_rate := coalesce((p->>'rate')::numeric, co.rate);
  if co.rate > 0 and (v_rate < co.rate * 0.8 or v_rate > co.rate * 1.2) then raise exception 'La tasa de la venta no coincide con la tasa vigente'; end if;
  if v_rate <= 0 then raise exception 'El comercio no tiene tasa configurada'; end if;
  if v_at > now() + interval '5 minutes' or v_at < now() - interval '7 days' then raise exception 'Fecha de la venta fuera de rango'; end if;
  v_max := case when public.is_admin() then 100 else co.max_discount end;
  if p->>'customer_id' is not null then
    select * into v_cust from public.customers where id = (p->>'customer_id')::uuid and company_id = v_c;
    if v_cust.id is null then raise exception 'Cliente no encontrado'; end if;
    if not public.is_admin() then v_list := v_cust.price_list; end if;     -- el vendedor usa la lista del cliente
  elsif not public.is_admin() then v_list := 'detal';
  end if;
  if v_sd < 0 or v_sd > 100 then raise exception 'Descuento inválido'; end if;

  -- productos: precio, descuento, IVA y existencia
  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from public.products where id = (it->>'product_id')::uuid and company_id = v_c for update;
    if pr.id is null or not pr.active then raise exception 'Producto no disponible'; end if;
    v_qty := (it->>'qty')::numeric; v_disc := coalesce((it->>'discount')::numeric, 0);
    if v_qty is null or v_qty <= 0 then raise exception 'Cantidad inválida en %', pr.name; end if;
    if v_qty > pr.stock then raise exception 'Solo hay % disponibles de %', pr.stock, pr.name; end if;
    if v_disc < 0 or v_disc > 100 or (100 - (100 - v_disc) * (100 - v_sd) / 100) > v_max + 0.000001 then
      raise exception '%', 'El descuento supera el máximo permitido (' || trim(to_char(v_max,'FM990D99')) || '%)'; end if;
    v_lp := coalesce((pr.prices->>v_list)::bigint, (pr.prices->>'detal')::bigint);
    if v_lp is null or v_lp <= 0 then raise exception '% no tiene precio', pr.name; end if;
    v_net := round(v_lp * (100 - v_disc) / 100.0 * (100 - v_sd) / 100.0);
    v_tax := case when pr.taxable then co.iva else 0 end;
    v_sub := v_sub + round(v_net * v_qty); v_gross := v_gross + round(v_lp * v_qty);
    v_iva := v_iva + round(round(v_net * v_qty) * v_tax / 100.0);
    v_items := v_items || jsonb_build_object('product_id', pr.id, 'name', pr.name, 'qty', v_qty, 'price', v_net, 'list_price', v_lp,
      'discount_pct', round(100 - (100 - v_disc) * (100 - v_sd) / 100, 2), 'cost', pr.cost, 'tax_rate', v_tax);
  end loop;
  v_total := v_sub + v_iva;

  -- pagos: conversión, IGTF solo sobre lo aplicado a la cuenta, crédito con límite
  for pay in select * from jsonb_array_elements(coalesce(p->'payments','[]')) loop
    v_m := pay->>'method'; v_native := round((pay->>'amount_native')::numeric, 2);
    if v_m not in ('usd','ves','pm','pos','zelle','credito') or v_native is null or v_native <= 0 then raise exception 'Pago inválido'; end if;
    if v_m in ('pm','zelle') and length(coalesce(pay->>'reference','')) < 4 then raise exception 'Falta la referencia del pago'; end if;
    v_rem := v_total - v_paid;
    v_usd := case when v_m in ('usd','zelle','credito') then round(v_native * 100) else round(v_native / v_rate * 100) end;
    v_igtf := 0; v_base := v_usd;
    if v_m = 'credito' then
      if v_cust.id is null then raise exception 'Para vender a crédito selecciona un cliente'; end if;
      v_base := least(v_usd, greatest(v_rem, 0)); v_usd := v_base; v_native := v_base / 100.0; v_credit := v_credit + v_base;
    else
      if co.igtf and v_m in ('usd','zelle') then
        v_applied := greatest(0, least(v_rem, round(v_usd / 1.03))); v_igtf := round(v_applied * 0.03); v_base := v_usd - v_igtf;
      end if;
      if v_rem > 0 and abs(v_base - v_rem) <= 1 then v_base := v_rem; end if;
    end if;
    v_paid := v_paid + v_base; v_igtf_total := v_igtf_total + v_igtf;
    v_pays := v_pays || jsonb_build_object('method', v_m, 'amount_native', v_native, 'usd', v_base, 'igtf', v_igtf, 'reference', nullif(trim(pay->>'reference'),''));
  end loop;
  if v_paid < v_total then raise exception 'El pago no cubre el total'; end if;
  if v_credit > 0 and v_cust.credit_limit > 0 and public.customer_balance(v_cust.id) + v_credit > v_cust.credit_limit then
    raise exception 'Supera el límite de crédito de %. Disponible: $%', v_cust.name, round(greatest(v_cust.credit_limit - public.customer_balance(v_cust.id), 0) / 100.0, 2); end if;

  -- registro (número consecutivo, existencia, movimientos)
  v_num := co.prefix || '-' || lpad(co.next_number::text, 6, '0');
  update public.companies set next_number = next_number + 1 where id = v_c;
  insert into public.sales (company_id, number, created_at, user_id, shift_id, customer_id, price_list, subtotal, iva, total, discount, igtf,
    change_amount, change_currency, rate, client_ref)
  values (v_c, v_num, v_at, auth.uid(), v_shift, v_cust.id, v_list, v_sub, v_iva, v_total, v_gross - v_sub, v_igtf_total,
    v_paid - v_total, case when p->>'change_currency' = 'VES' then 'VES' else 'USD' end, v_rate, (p->>'client_ref')::uuid)
  returning id into v_sale;
  insert into public.sale_items (sale_id, company_id, product_id, name, qty, price, list_price, discount_pct, cost, tax_rate)
  select v_sale, v_c, (x->>'product_id')::uuid, x->>'name', (x->>'qty')::numeric, (x->>'price')::bigint, (x->>'list_price')::bigint,
         (x->>'discount_pct')::numeric, (x->>'cost')::bigint, (x->>'tax_rate')::numeric from jsonb_array_elements(v_items) x;
  insert into public.payments (sale_id, company_id, method, amount_native, usd, igtf, reference)
  select v_sale, v_c, x->>'method', (x->>'amount_native')::numeric, (x->>'usd')::bigint, (x->>'igtf')::bigint, x->>'reference' from jsonb_array_elements(v_pays) x;
  update public.products t set stock = t.stock - x.qty from (select (e->>'product_id')::uuid pid, (e->>'qty')::numeric qty from jsonb_array_elements(v_items) e) x where t.id = x.pid;
  insert into public.stock_moves (company_id, product_id, qty, reason, ref_type, ref_id, user_id)
  select v_c, (e->>'product_id')::uuid, -(e->>'qty')::numeric, 'Venta ' || v_num, 'sale', v_sale, auth.uid() from jsonb_array_elements(v_items) e;
  perform public._log(v_c, 'Registró la venta ' || v_num || ' por $' || to_char(v_total / 100.0, 'FM999G999G990D00') || case when v_gross > v_sub then ' con descuento' else '' end);
  return jsonb_build_object('id', v_sale, 'number', v_num, 'subtotal', v_sub, 'iva', v_iva, 'total', v_total, 'igtf', v_igtf_total,
    'discount', v_gross - v_sub, 'change', v_paid - v_total);
end $$;

revoke all on function public._close_shift(uuid,jsonb,uuid) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['customer_balance(uuid)','open_shift(numeric,numeric)','shift_expected(uuid)','close_shift(jsonb)',
    'force_close_shift(uuid,jsonb)','register_sale(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop; end $$;

commit;
