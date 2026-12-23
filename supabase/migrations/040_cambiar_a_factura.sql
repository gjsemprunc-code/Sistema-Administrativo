-- 040 · Cambiar a factura: la boleta (Chile) o la factura a consumidor final (Venezuela) de una venta se reemplaza por
-- una factura a nombre del cliente que la pide. Se emite una nota de crédito fiscal que anula el documento original y
-- una factura nueva con los mismos productos, montos e IVA. La venta no cambia: ni inventario, ni caja, ni pagos.
-- · Una venta puede tener varios documentos, pero uno solo vigente; el reemplazado queda 'anulado' en el historial.
-- · Los documentos del cambio guardan su propio receptor (own_customer + customer_id): la nota de crédito va al receptor
--   original y la factura al cliente nuevo, aunque la venta pase a ese cliente.

alter table public.fiscal_documents add column if not exists replaces uuid references public.fiscal_documents(id);
alter table public.fiscal_documents add column if not exists voids uuid references public.fiscal_documents(id);
alter table public.fiscal_documents add column if not exists customer_id uuid references public.customers(id);
alter table public.fiscal_documents add column if not exists own_customer boolean not null default false;
alter table public.fiscal_documents add column if not exists reason text;
alter table public.fiscal_documents add column if not exists requested_by uuid references public.profiles(id);

-- un solo documento vigente por venta (las notas de crédito de anulación y los anulados no cuentan)
drop index if exists public.fiscal_documents_sale_uq;
create unique index if not exists fiscal_documents_sale_vigente_uq on public.fiscal_documents(sale_id)
  where sale_id is not null and doc_type <> 'nota_credito' and status <> 'anulado';
create index if not exists fiscal_documents_sale on public.fiscal_documents(sale_id) where sale_id is not null;

-- la nota de crédito de una devolución hace referencia al documento vigente de la venta
create or replace function public._fiscal_on_credit_note() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d public.fiscal_documents;
begin
  select * into d from public.fiscal_documents where sale_id = new.sale_id and doc_type <> 'nota_credito' and status <> 'anulado' order by created_at desc limit 1;
  if d.id is not null then
    insert into public.fiscal_documents(company_id, credit_note_id, country, doc_type, provider) values (new.company_id, new.id, d.country, 'nota_credito', d.provider);
  end if;
  return new;
end $$;
revoke all on function public._fiscal_on_credit_note() from public, anon, authenticated;

-- simulador: receptor propio de los documentos del cambio, motivo y referencia de la nota de crédito de anulación
do $mig$
declare d text;
begin
  d := pg_get_functiondef('public._fiscal_simulate(uuid)'::regprocedure);
  d := replace(d, $r$from public.fiscal_documents f where f.sale_id = v_sale;$r$,
    $r$from public.fiscal_documents f where f.sale_id = v_sale and f.doc_type <> 'nota_credito' and f.status <> 'anulado' order by f.created_at desc limit 1;$r$);
  d := replace(d, $r$  if k.id is not null then select * into k from public.customers where id = k.id; end if;$r$,
    $r$  /*cambio*/ if d.own_customer then k := null; k.id := d.customer_id; end if;
  if d.voids is not null then
    v_tot := v_tot || jsonb_build_object('motivo', d.reason);
    select jsonb_build_object('tipo', f.doc_type, 'folio', f.folio, 'numero_control', f.control_number) into v_ref from public.fiscal_documents f where f.id = d.voids;
  elsif d.replaces is not null then
    select jsonb_build_object('reemplaza', f.doc_type, 'folio', f.folio, 'numero_control', f.control_number) into v_ref from public.fiscal_documents f where f.id = d.replaces;
  end if;
  if k.id is not null then select * into k from public.customers where id = k.id; end if;$r$);
  if position('/*cambio*/' in d) = 0 or position('f.status <> ''anulado'' order by f.created_at desc limit 1;' in d) = 0 then raise exception '_fiscal_simulate: no se pudo adaptar'; end if;
  execute d;

  -- reportes: receptor propio y la nota de crédito de anulación en negativo
  d := pg_get_functiondef('public.report_range(timestamptz,timestamptz)'::regprocedure);
  d := replace(d, $r$        'customer', coalesce((select k.name from public.sales s join public.customers k on k.id = s.customer_id where s.id = f.sale_id),$r$,
    $r$        'customer', case when f.own_customer then (select k.name from public.customers k where k.id = f.customer_id) else coalesce((select k.name from public.sales s join public.customers k on k.id = s.customer_id where s.id = f.sale_id),$r$);
  d := replace(d, $r$(select k.name from public.credit_notes n join public.customers k on k.id = n.customer_id where n.id = f.credit_note_id)),$r$,
    $r$(select k.name from public.credit_notes n join public.customers k on k.id = n.customer_id where n.id = f.credit_note_id)) end, 'reason', f.reason,$r$);
  d := replace(d, $r$        'total', coalesce((select s.total + s.igtf from public.sales s where s.id = f.sale_id),$r$,
    $r$        'total', coalesce((select case when f.voids is not null then -(s.total + s.igtf) else s.total + s.igtf end from public.sales s where s.id = f.sale_id),$r$);
  if position('when f.own_customer then' in d) = 0 or position('end, ''reason'', f.reason,' in d) = 0 or position('when f.voids is not null then -(s.total' in d) = 0 then
    raise exception 'report_range: no se pudo adaptar'; end if;
  execute d;
end $mig$;

-- cambiar el documento de una venta por una factura a nombre del cliente
-- p_fill: datos que faltan del cliente (documento, giro, dirección, comuna, ciudad, correo); solo completa campos vacíos
create or replace function public.change_to_factura(p_sale uuid, p_customer uuid, p_fill jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := public.my_company(); co public.companies; s public.sales; d public.fiscal_documents; k public.customers; v_nc uuid; v_fa uuid; v_old uuid; v_txt text;
begin
  select * into co from public.companies where id = c;
  select * into s from public.sales where id = p_sale and company_id = c for update;
  if s.id is null then raise exception 'Venta no encontrada'; end if;
  if not public.has_role(array['admin','supervisor']) and not (s.user_id = auth.uid() and public._local_date(c, s.created_at) = public._local_date(c, now())) then
    raise exception 'Solo el administrador o el supervisor pueden cambiar el documento de esta venta (el cajero, solo en sus ventas del día)'; end if;
  if co.fiscal_provider is null then raise exception 'Este comercio no tiene activada la emisión de documentos fiscales'; end if;
  if date_trunc('month', public._local_date(c, s.created_at)) <> date_trunc('month', public._local_date(c, now())) then
    raise exception 'Solo se cambia el documento de ventas del mes en curso (la venta % es del %)', s.number, to_char(public._local_date(c, s.created_at), 'DD/MM/YYYY'); end if;
  if exists (select 1 from public.credit_notes where sale_id = s.id) then raise exception 'La venta % tiene devoluciones: el cambio de documento lo hace el administrador a mano', s.number; end if;
  select * into d from public.fiscal_documents where sale_id = s.id and doc_type <> 'nota_credito' and status <> 'anulado' order by created_at desc limit 1;
  if d.id is null then raise exception 'La venta % no tiene documento fiscal', s.number; end if;
  if d.status = 'pendiente' then raise exception 'El documento de la venta % todavía se está emitiendo: espera a que sea aceptado', s.number; end if;
  select * into k from public.customers where id = p_customer and company_id = c;
  if k.id is null then raise exception 'Selecciona el cliente que pide la factura'; end if;
  if coalesce(p_fill, '{}') <> '{}' then
    update public.customers set doc = coalesce(nullif(trim(doc), ''), nullif(left(trim(p_fill->>'doc'), 20), '')), giro = coalesce(nullif(trim(giro), ''), nullif(left(trim(p_fill->>'giro'), 80), '')),
      address = coalesce(nullif(trim(address), ''), nullif(left(trim(p_fill->>'address'), 150), '')), comuna = coalesce(nullif(trim(comuna), ''), nullif(left(trim(p_fill->>'comuna'), 60), '')),
      city = coalesce(nullif(trim(city), ''), nullif(left(trim(p_fill->>'city'), 60), '')), email = coalesce(nullif(trim(email), ''), nullif(left(trim(p_fill->>'email'), 120), ''))
      where id = k.id returning * into k;
  end if;
  if s.customer_id is not null and s.customer_id <> k.id then
    raise exception 'La venta % es de %: la factura sale a su nombre', s.number, (select name from public.customers where id = s.customer_id); end if;
  v_old := case when d.own_customer then d.customer_id else s.customer_id end;   -- receptor del documento vigente
  if d.doc_type = 'factura' and v_old = k.id then raise exception 'La venta % ya tiene factura a nombre de %', s.number, k.name; end if;
  if co.country = 'CL' then
    if not public._rut_ok(k.doc) then raise exception 'El RUT del cliente no es válido'; end if;
    if coalesce(k.giro, '') = '' or coalesce(k.address, '') = '' then raise exception 'La factura necesita giro y dirección del cliente'; end if;
  elsif coalesce(k.doc, '') = '' then raise exception 'La factura necesita la cédula o RIF del cliente';
  end if;

  -- el documento original deja de estar vigente; si fue aceptado, lo anula una nota de crédito fiscal
  update public.fiscal_documents set status = 'anulado', own_customer = true, customer_id = v_old, updated_at = now(),
    reason = coalesce(reason, 'Reemplazado por factura a ' || k.name) where id = d.id;
  if d.status = 'aceptado' then
    insert into public.fiscal_documents(company_id, sale_id, country, doc_type, provider, voids, customer_id, own_customer, reason, requested_by)
      values (c, s.id, d.country, 'nota_credito', d.provider, d.id, v_old, true, 'Anula el documento por cambio a factura a solicitud del cliente', auth.uid()) returning id into v_nc;
  end if;
  update public.sales set customer_id = k.id, doc_type = 'factura' where id = s.id;
  insert into public.fiscal_documents(company_id, sale_id, country, doc_type, provider, replaces, customer_id, own_customer, reason, requested_by)
    values (c, s.id, d.country, 'factura', d.provider, d.id, k.id, true, 'Cambio a factura a solicitud del cliente', auth.uid()) returning id into v_fa;

  -- el simulador emite en el momento; un proveedor real los toma la tarea programada
  if d.provider in ('simulador','simulador_caida') then
    if v_nc is not null then perform public._fiscal_simulate(v_nc); end if;
    perform public._fiscal_simulate(v_fa);
  end if;

  v_txt := case d.doc_type when 'boleta' then 'boleta' else 'factura' end || coalesce(' ' || d.folio, '') || case when d.status = 'aceptado' then ' anulada con nota de crédito' || coalesce(' ' || (select folio from public.fiscal_documents where id = v_nc), '') else ' (rechazada) reemplazada' end;
  perform public._log(c, 'Cambió el documento de la venta ' || s.number || ': ' || v_txt || '; factura' || coalesce(' ' || (select folio from public.fiscal_documents where id = v_fa), '') || ' a ' || k.name);
  return jsonb_build_object('nc', (select jsonb_build_object('id', id, 'status', status, 'folio', folio, 'error', error) from public.fiscal_documents where id = v_nc),
    'factura', (select jsonb_build_object('id', id, 'status', status, 'folio', folio, 'error', error) from public.fiscal_documents where id = v_fa));
end $$;
revoke all on function public.change_to_factura(uuid, uuid, jsonb) from public, anon;
grant execute on function public.change_to_factura(uuid, uuid, jsonb) to authenticated;
