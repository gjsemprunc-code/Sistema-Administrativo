-- =====================================================================
-- Caja Clara · Migración 004: devoluciones, abonos, compras, gastos, inventario, conciliación
-- =====================================================================
begin;

-- ---------- notas de crédito (devoluciones) ----------
-- p = { sale_id, items:[{product_id, qty}], reason, refund_method ('usd'|'ves'|'pm'|'saldo'), restock,
--       auth_username, auth_password }   (las credenciales solo si quien llama es vendedor)
create or replace function public.create_credit_note(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_c uuid := public.my_company(); co public.companies; s public.sales; v_auth uuid; v_shift uuid; v_m text := p->>'refund_method';
  it jsonb; si public.sale_items; v_qty numeric; v_left numeric; v_sub bigint := 0; v_iva bigint := 0; v_total bigint; v_nc uuid; v_num text;
  v_items jsonb := '[]'; v_restock boolean := coalesce((p->>'restock')::boolean, true); v_cred boolean; v_native numeric;
begin
  if v_c is null or public.my_role() not in ('admin','empleado') then raise exception 'No tienes permiso para esta acción'; end if;
  select * into s from public.sales where id = (p->>'sale_id')::uuid and company_id = v_c for update;
  if s.id is null then raise exception 'Venta no encontrada'; end if;
  if s.status = 'devuelta' then raise exception 'Esta venta ya fue devuelta por completo'; end if;
  -- autorización: el administrador directamente; el vendedor con usuario y clave de un administrador del mismo comercio
  if public.is_admin() then v_auth := null;
  else
    select pr.id into v_auth from public.profiles pr join auth.users u on u.id = pr.id
    where pr.username = lower(trim(coalesce(p->>'auth_username',''))) and pr.role = 'admin' and pr.active and pr.company_id = v_c
      and u.encrypted_password = extensions.crypt(coalesce(p->>'auth_password',''), u.encrypted_password);
    if v_auth is null then
      perform public._log(v_c, 'Intento de autorización de devolución fallido sobre ' || s.number);
      raise exception 'Usuario o contraseña de administrador incorrectos'; end if;
  end if;
  v_cred := exists (select 1 from public.payments where sale_id = s.id and method = 'credito');
  if v_cred and v_m <> 'saldo' then raise exception 'Esta venta fue a crédito: la devolución se descuenta de la deuda del cliente'; end if;
  if v_m not in ('usd','ves','pm','saldo') then raise exception 'Forma de reintegro inválida'; end if;
  if v_m = 'saldo' and s.customer_id is null then raise exception 'Esta venta no tiene cliente'; end if;
  select id into v_shift from public.shifts where company_id = v_c and user_id = auth.uid() and status = 'abierto';
  if v_m in ('usd','ves') and v_shift is null then raise exception 'Abre tu turno de caja para devolver efectivo'; end if;
  if length(trim(coalesce(p->>'reason',''))) < 3 then raise exception 'Indica el motivo de la devolución'; end if;

  for it in select * from jsonb_array_elements(coalesce(p->'items','[]')) loop
    v_qty := (it->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then continue; end if;
    select * into si from public.sale_items where sale_id = s.id and product_id = (it->>'product_id')::uuid;
    if si.id is null then raise exception 'El producto no está en la venta'; end if;
    v_left := si.qty - coalesce((select sum(ci.qty) from public.credit_note_items ci join public.credit_notes n on n.id = ci.credit_note_id
                                 where n.sale_id = s.id and ci.product_id = si.product_id), 0);
    if v_qty > v_left then raise exception 'Solo se pueden devolver % de %', replace(regexp_replace(v_left::text, '\.?0+$', ''), '.', ','), si.name; end if;
    v_sub := v_sub + round(si.price * v_qty); v_iva := v_iva + round(round(si.price * v_qty) * si.tax_rate / 100.0);
    v_items := v_items || jsonb_build_object('product_id', si.product_id, 'name', si.name, 'qty', v_qty, 'price', si.price, 'cost', si.cost, 'tax_rate', si.tax_rate);
  end loop;
  if jsonb_array_length(v_items) = 0 then raise exception 'Indica cuántas unidades se devuelven'; end if;
  v_total := v_sub + v_iva;
  select * into co from public.companies where id = v_c for update;
  v_num := 'NC-' || co.prefix || '-' || lpad(co.next_nc::text, 5, '0');
  update public.companies set next_nc = next_nc + 1 where id = v_c;
  v_native := case when v_m = 'ves' or v_m = 'pm' then round(v_total / 100.0 * co.rate, 2) else round(v_total / 100.0, 2) end;
  insert into public.credit_notes (company_id, number, sale_id, customer_id, user_id, authorized_by, shift_id, subtotal, iva, total, reason, restock, refund_method, refund_native)
  values (v_c, v_num, s.id, s.customer_id, auth.uid(), v_auth, v_shift, v_sub, v_iva, v_total, trim(p->>'reason'), v_restock, v_m, v_native)
  returning id into v_nc;
  insert into public.credit_note_items (credit_note_id, company_id, product_id, name, qty, price, cost, tax_rate)
  select v_nc, v_c, (x->>'product_id')::uuid, x->>'name', (x->>'qty')::numeric, (x->>'price')::bigint, (x->>'cost')::bigint, (x->>'tax_rate')::numeric
  from jsonb_array_elements(v_items) x;
  if v_m = 'saldo' then
    insert into public.receipts (company_id, customer_id, user_id, shift_id, method, amount_native, usd) values (v_c, s.customer_id, auth.uid(), null, 'saldo', v_total / 100.0, v_total);
  end if;
  if v_restock then
    update public.products t set stock = t.stock + x.qty from (select (e->>'product_id')::uuid pid, (e->>'qty')::numeric qty from jsonb_array_elements(v_items) e) x where t.id = x.pid;
    insert into public.stock_moves (company_id, product_id, qty, reason, ref_type, ref_id, user_id)
    select v_c, (e->>'product_id')::uuid, (e->>'qty')::numeric, 'Devolución ' || v_num, 'credit_note', v_nc, auth.uid() from jsonb_array_elements(v_items) e;
  end if;
  update public.sales set status = case when not exists (
      select 1 from public.sale_items i where i.sale_id = s.id and i.qty > coalesce((select sum(ci.qty) from public.credit_note_items ci join public.credit_notes n on n.id = ci.credit_note_id where n.sale_id = s.id and ci.product_id = i.product_id), 0))
    then 'devuelta' else 'parcial' end where id = s.id;
  perform public._log(v_c, 'Emitió la nota de crédito ' || v_num || ' por $' || to_char(v_total / 100.0, 'FM999G999G990D00') || ' (' || trim(p->>'reason') || ') sobre ' || s.number
    || case when v_auth is not null then ', autorizada por ' || (select name from public.profiles where id = v_auth) else '' end);
  return jsonb_build_object('id', v_nc, 'number', v_num, 'total', v_total, 'refund_native', v_native);
end $$;

-- ---------- abonos de clientes ----------
create or replace function public.register_receipt(p_customer uuid, p_method text, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); co public.companies; k public.customers; v_usd bigint; v_bal bigint; v_shift uuid;
begin
  if v_c is null or public.my_role() not in ('admin','empleado') then raise exception 'No tienes permiso para esta acción'; end if;
  select * into k from public.customers where id = p_customer and company_id = v_c;
  if k.id is null then raise exception 'Cliente no encontrado'; end if;
  if p_method not in ('usd','ves','pm','pos','zelle') or p_amount is null or p_amount <= 0 then raise exception 'Abono inválido'; end if;
  select * into co from public.companies where id = v_c;
  v_usd := case when p_method in ('usd','zelle') then round(p_amount * 100) else round(p_amount / co.rate * 100) end;
  v_bal := public._customer_balance(k.id);
  if v_usd > v_bal + 1 then raise exception 'El abono supera la deuda del cliente ($%)', round(v_bal / 100.0, 2); end if;
  select id into v_shift from public.shifts where company_id = v_c and user_id = auth.uid() and status = 'abierto';
  insert into public.receipts (company_id, customer_id, user_id, shift_id, method, amount_native, usd) values (v_c, k.id, auth.uid(), v_shift, p_method, round(p_amount, 2), least(v_usd, v_bal));
  perform public._log(v_c, 'Registró un abono de $' || to_char(least(v_usd, v_bal) / 100.0, 'FM999G999G990D00') || ' de ' || k.name);
  return jsonb_build_object('balance', public._customer_balance(k.id));
end $$;

-- ---------- compras ----------
-- p = { supplier_id, supplier_doc, paid, items:[{product_id, qty, cost}] }   cost en centavos
create or replace function public.register_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); co public.companies; v_id uuid; v_num text; it jsonb; pr public.products; v_total bigint := 0; v_q numeric; v_cost bigint;
begin
  if not public.is_admin() then raise exception 'No tienes permiso para esta acción'; end if;
  if not exists (select 1 from public.suppliers where id = (p->>'supplier_id')::uuid and company_id = v_c) then raise exception 'Elige el proveedor'; end if;
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'Agrega productos a la compra'; end if;
  select * into co from public.companies where id = v_c for update;
  v_num := 'C-' || lpad(co.next_purchase::text, 5, '0');
  update public.companies set next_purchase = next_purchase + 1 where id = v_c;
  insert into public.purchases (company_id, number, supplier_id, supplier_doc, user_id, total, status)
  values (v_c, v_num, (p->>'supplier_id')::uuid, nullif(trim(p->>'supplier_doc'),''), auth.uid(), 0, case when (p->>'paid')::boolean then 'pagada' else 'pendiente' end)
  returning id into v_id;
  for it in select * from jsonb_array_elements(p->'items') loop
    select * into pr from public.products where id = (it->>'product_id')::uuid and company_id = v_c for update;
    v_q := (it->>'qty')::numeric; v_cost := (it->>'cost')::bigint;
    if pr.id is null then raise exception 'Producto no encontrado'; end if;
    if v_q is null or v_q <= 0 then raise exception 'Cantidad inválida en %', pr.name; end if;
    if v_cost is null or v_cost < 0 then raise exception 'El costo no puede ser negativo'; end if;
    insert into public.purchase_items (purchase_id, company_id, product_id, name, qty, cost) values (v_id, v_c, pr.id, pr.name, v_q, v_cost);
    update public.products set stock = stock + v_q, cost = case when v_cost > 0 then v_cost else cost end where id = pr.id;
    insert into public.stock_moves (company_id, product_id, qty, reason, ref_type, ref_id, user_id) values (v_c, pr.id, v_q, 'Compra ' || v_num, 'purchase', v_id, auth.uid());
    v_total := v_total + round(v_q * v_cost);
  end loop;
  update public.purchases set total = v_total where id = v_id;
  perform public._log(v_c, 'Registró la compra ' || v_num || ' por $' || to_char(v_total / 100.0, 'FM999G999G990D00'));
  return jsonb_build_object('id', v_id, 'number', v_num, 'total', v_total);
end $$;

create or replace function public.mark_purchase_paid(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_num text;
begin
  if not public.is_admin() then raise exception 'No tienes permiso para esta acción'; end if;
  update public.purchases set status = 'pagada' where id = p_id and company_id = public.my_company() and status = 'pendiente' returning number into v_num;
  if v_num is null then raise exception 'Compra no encontrada o ya pagada'; end if;
  perform public._log(public.my_company(), 'Marcó como pagada la compra ' || v_num);
end $$;

-- ---------- gastos y retiros ----------
-- p = { kind, category, description, method, amount_native, from_shift }
create or replace function public.register_expense(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); co public.companies; v_shift uuid; v_m text := p->>'method'; v_amt numeric := round((p->>'amount_native')::numeric, 2);
  v_kind text := coalesce(p->>'kind','gasto'); v_id uuid; v_exp numeric;
begin
  if v_c is null or public.my_role() not in ('admin','empleado') then raise exception 'No tienes permiso para esta acción'; end if;
  if v_m not in ('usd','ves','pm','pos','zelle') or v_amt is null or v_amt <= 0 then raise exception 'Monto inválido'; end if;
  if length(trim(coalesce(p->>'description',''))) < 2 then raise exception 'Escribe una descripción'; end if;
  if v_kind not in ('gasto','retiro') then raise exception 'Tipo inválido'; end if;
  select * into co from public.companies where id = v_c;
  if coalesce((p->>'from_shift')::boolean, not public.is_admin()) then
    select id into v_shift from public.shifts where company_id = v_c and user_id = auth.uid() and status = 'abierto';
    if v_shift is null then raise exception 'Abre tu turno para registrar retiros'; end if;
    if v_m in ('usd','ves') then
      v_exp := (public.shift_expected(v_shift)->>v_m)::numeric;
      if v_amt > v_exp + 0.01 then raise exception 'No hay suficiente efectivo en caja (%)', v_exp; end if;
    end if;
  elsif not public.is_admin() then raise exception 'No tienes permiso para esta acción';
  end if;
  insert into public.expenses (company_id, kind, category, description, method, amount_native, usd, user_id, shift_id)
  values (v_c, v_kind, coalesce(nullif(trim(p->>'category'),''),'Otros'), trim(p->>'description'), v_m, v_amt,
          case when v_m in ('usd','zelle') then round(v_amt * 100) else round(v_amt / co.rate * 100) end, auth.uid(), v_shift)
  returning id into v_id;
  perform public._log(v_c, 'Registró ' || case when v_kind = 'retiro' then 'un retiro' else 'un gasto' end || ' de ' || v_amt || ' (' || v_m || '): ' || trim(p->>'description'));
  return v_id;
end $$;

-- ---------- inventario ----------
create or replace function public.adjust_stock(p_product uuid, p_mode text, p_qty numeric, p_reason text) returns numeric
language plpgsql security definer set search_path = '' as $$
declare pr public.products; v_new numeric;
begin
  if not public.is_admin() then raise exception 'No tienes permiso para esta acción'; end if;
  select * into pr from public.products where id = p_product and company_id = public.my_company() for update;
  if pr.id is null then raise exception 'Producto no encontrado'; end if;
  if p_qty is null or p_qty < 0 then raise exception 'Cantidad inválida'; end if;
  v_new := case p_mode when 'in' then pr.stock + p_qty when 'out' then greatest(0, pr.stock - p_qty) when 'set' then p_qty else null end;
  if v_new is null then raise exception 'Tipo de ajuste inválido'; end if;
  update public.products set stock = v_new where id = pr.id;
  insert into public.stock_moves (company_id, product_id, qty, reason, ref_type, user_id) values (pr.company_id, pr.id, v_new - pr.stock, 'Ajuste: ' || coalesce(p_reason,'sin motivo'), 'adjust', auth.uid());
  perform public._log(pr.company_id, 'Ajustó ' || pr.name || ': ' || pr.stock || ' → ' || v_new || ' (' || coalesce(p_reason,'sin motivo') || ')');
  return v_new;
end $$;

-- ---------- conciliación de pagos ----------
create or replace function public.verify_payment(p_payment uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ref text; v_num text;
begin
  if not public.is_admin() then raise exception 'No tienes permiso para esta acción'; end if;
  update public.payments set verified = true, verified_by = auth.uid(), verified_at = now()
  where id = p_payment and company_id = public.my_company() and not verified returning reference into v_ref;
  if not found then raise exception 'Pago no encontrado o ya verificado'; end if;
  select s.number into v_num from public.payments p join public.sales s on s.id = p.sale_id where p.id = p_payment;
  perform public._log(public.my_company(), 'Verificó el pago ref. ' || coalesce(v_ref,'—') || ' de ' || v_num);
end $$;

do $$ declare f text; begin
  foreach f in array array['create_credit_note(jsonb)','register_receipt(uuid,text,numeric)','register_purchase(jsonb)','mark_purchase_paid(uuid)',
    'register_expense(jsonb)','adjust_stock(uuid,text,numeric,text)','verify_payment(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop; end $$;

commit;
