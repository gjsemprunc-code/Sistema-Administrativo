-- 021 · Documentos fiscales (base, sin proveedor real todavía).
-- · Datos fiscales del comercio y del cliente.
-- · Tipo de documento en cada venta: boleta o factura (Chile), factura (Venezuela); 'nota' = sin emisión fiscal.
-- · Registro de documentos fiscales con estados y reintentos, creado solo al registrar ventas y notas de crédito.
-- · Proveedor de prueba "simulador": asigna folio o número de control y acepta o rechaza, para probar todo el flujo.
-- La emisión queda DESACTIVADA en cada comercio hasta que el super admin la active (fiscal_provider).

-- ===== datos fiscales =====
alter table public.companies add column if not exists legal_name text;
alter table public.companies add column if not exists giro text;
alter table public.companies add column if not exists activity_code text;
alter table public.companies add column if not exists comuna text;
alter table public.companies add column if not exists city text;
alter table public.companies add column if not exists fiscal_provider text;     -- null = sin emisión; 'simulador' = pruebas
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'companies_fiscal_provider_check') then
    alter table public.companies add constraint companies_fiscal_provider_check check (fiscal_provider is null or fiscal_provider in ('simulador'));
  end if;
end $$;

alter table public.customers add column if not exists address text;
alter table public.customers add column if not exists comuna text;
alter table public.customers add column if not exists city text;
alter table public.customers add column if not exists email text;
alter table public.customers add column if not exists giro text;
grant update (address, comuna, city, email, giro) on public.customers to authenticated;

alter table public.sales add column if not exists doc_type text not null default 'nota';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sales_doc_type_check') then
    alter table public.sales add constraint sales_doc_type_check check (doc_type in ('nota','boleta','factura'));
  end if;
end $$;

-- validadores de documento de identidad
create or replace function public._rut_ok(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare s text := upper(regexp_replace(coalesce(p,''), '[.\s-]', '', 'g')); body text; dv text; sum int := 0; mul int := 2; r int; i int;
begin
  if s !~ '^\d{1,8}[\dK]$' then return false; end if;
  body := left(s, length(s) - 1); dv := right(s, 1);
  for i in reverse length(body)..1 loop sum := sum + substr(body, i, 1)::int * mul; mul := case when mul = 7 then 2 else mul + 1 end; end loop;
  r := 11 - (sum % 11);
  return dv = case r when 11 then '0' when 10 then 'K' else r::text end;
end $$;
create or replace function public._rif_ok(p text) returns boolean
language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p,''), '[.\s-]', '', 'g')) ~ '^[VEJPG]?\d{6,10}$'
$$;

-- ===== registro de documentos fiscales =====
create table if not exists public.fiscal_documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  sale_id uuid references public.sales(id),
  credit_note_id uuid references public.credit_notes(id),
  country text not null,
  doc_type text not null check (doc_type in ('boleta','factura','nota_credito')),
  status text not null default 'pendiente' check (status in ('pendiente','aceptado','rechazado','anulado')),
  provider text not null,
  folio bigint, control_number text,
  issued_at timestamptz,
  payload jsonb, response jsonb, error text,
  attempts int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((sale_id is not null) <> (credit_note_id is not null))
);
create index if not exists fiscal_documents_company_status on public.fiscal_documents(company_id, status);
create unique index if not exists fiscal_documents_sale_uq on public.fiscal_documents(sale_id) where sale_id is not null;
create unique index if not exists fiscal_documents_cn_uq on public.fiscal_documents(credit_note_id) where credit_note_id is not null;
alter table public.fiscal_documents enable row level security;
revoke all on public.fiscal_documents from anon, authenticated;
grant select on public.fiscal_documents to authenticated;
drop policy if exists fiscal_documents_read on public.fiscal_documents;
create policy fiscal_documents_read on public.fiscal_documents for select to authenticated using (
  (company_id = public.my_company() and ((select public.has_any(array['ventas','inicio','reportes']))
     or (sale_id is not null and (select public.has_menu('vender')) and exists (select 1 from public.sales s where s.id = fiscal_documents.sale_id and s.user_id = auth.uid()))))
  or public.is_super());

-- folios correlativos por comercio y tipo de documento (los entrega el proveedor; aquí, el simulador)
create table if not exists public.fiscal_folios (company_id uuid not null references public.companies(id), doc_type text not null, next bigint not null default 1, primary key (company_id, doc_type));
alter table public.fiscal_folios enable row level security;
revoke all on public.fiscal_folios from anon, authenticated;

-- al registrar una venta o una nota de crédito de un comercio con emisión activa, nace su documento pendiente
create or replace function public._fiscal_on_sale() returns trigger
language plpgsql security definer set search_path = '' as $$
declare co public.companies;
begin
  select * into co from public.companies where id = new.company_id;
  if co.fiscal_provider is not null and new.doc_type in ('boleta','factura') then
    insert into public.fiscal_documents(company_id, sale_id, country, doc_type, provider) values (new.company_id, new.id, co.country, new.doc_type, co.fiscal_provider);
  end if;
  return new;
end $$;
drop trigger if exists fiscal_on_sale on public.sales;
create trigger fiscal_on_sale after insert on public.sales for each row execute function public._fiscal_on_sale();

create or replace function public._fiscal_on_credit_note() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d public.fiscal_documents;
begin
  select * into d from public.fiscal_documents where sale_id = new.sale_id;
  if d.id is not null then
    insert into public.fiscal_documents(company_id, credit_note_id, country, doc_type, provider) values (new.company_id, new.id, d.country, 'nota_credito', d.provider);
  end if;
  return new;
end $$;
drop trigger if exists fiscal_on_credit_note on public.credit_notes;
create trigger fiscal_on_credit_note after insert on public.credit_notes for each row execute function public._fiscal_on_credit_note();

-- ===== simulador del proveedor =====
-- Revisa los datos que exigiría un proveedor real, arma la "foto" del documento y lo acepta (folio o número de control) o lo rechaza.
-- Para probar un rechazo: un cliente cuyo nombre contenga "RECHAZO".
create or replace function public._fiscal_simulate(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare d public.fiscal_documents; co public.companies; k public.customers; v_sale uuid; v_err text; v_folio bigint; v_payload jsonb; v_items jsonb; v_tot jsonb; v_ref jsonb;
begin
  select * into d from public.fiscal_documents where id = p_id for update;
  if d.id is null or d.status not in ('pendiente','rechazado') or d.provider <> 'simulador' then return coalesce(d.status, 'no existe'); end if;
  select * into co from public.companies where id = d.company_id;
  if d.sale_id is not null then
    select s.customer_id, jsonb_build_object('numero', s.number, 'fecha', s.created_at, 'neto', s.subtotal, 'iva', s.iva, 'total', s.total) into k.id, v_tot from public.sales s where s.id = d.sale_id;
    select coalesce(jsonb_agg(jsonb_build_object('nombre', i.name, 'cantidad', i.qty, 'precio_neto', i.price, 'tasa_iva', i.tax_rate)), '[]') into v_items from public.sale_items i where i.sale_id = d.sale_id;
  else
    select n.sale_id, n.customer_id, jsonb_build_object('numero', n.number, 'fecha', n.created_at, 'neto', n.subtotal, 'iva', n.iva, 'total', n.total, 'motivo', n.reason) into v_sale, k.id, v_tot from public.credit_notes n where n.id = d.credit_note_id;
    select coalesce(jsonb_agg(jsonb_build_object('nombre', i.name, 'cantidad', i.qty, 'precio_neto', i.price, 'tasa_iva', i.tax_rate)), '[]') into v_items from public.credit_note_items i where i.credit_note_id = d.credit_note_id;
    select jsonb_build_object('tipo', f.doc_type, 'folio', f.folio, 'numero_control', f.control_number) into v_ref from public.fiscal_documents f where f.sale_id = v_sale;
  end if;
  if k.id is not null then select * into k from public.customers where id = k.id; end if;

  -- validaciones como las de un proveedor real
  v_err := case
    when coalesce(co.legal_name, '') = '' then 'Falta la razón social del comercio (Configuración → Datos fiscales)'
    when co.country = 'CL' and not public._rut_ok(co.rif) then 'El RUT del comercio no es válido'
    when co.country = 'CL' and coalesce(co.giro, '') = '' then 'Falta el giro del comercio'
    when co.country = 'VE' and not public._rif_ok(co.rif) then 'El RIF del comercio no es válido'
    when d.doc_type = 'factura' and co.country = 'CL' and k.id is null then 'La factura necesita un cliente'
    when d.doc_type = 'factura' and co.country = 'CL' and not public._rut_ok(k.doc) then 'El RUT del cliente no es válido'
    when d.doc_type = 'factura' and co.country = 'CL' and (coalesce(k.giro, '') = '' or coalesce(k.address, '') = '') then 'La factura necesita giro y dirección del cliente'
    when d.doc_type = 'factura' and co.country = 'VE' and k.id is not null and coalesce(k.doc, '') = '' then 'La factura necesita la cédula o RIF del cliente (o emítela a consumidor final)'
    when d.doc_type = 'nota_credito' and v_ref ->> 'tipo' is null then 'La nota de crédito no tiene documento de referencia'
    when k.name ilike '%RECHAZO%' then 'Rechazo simulado por el proveedor de prueba'
    else null end;
  v_payload := jsonb_build_object('pais', co.country, 'tipo', d.doc_type,
    'emisor', jsonb_build_object('razon_social', co.legal_name, 'id', co.rif, 'giro', co.giro, 'actividad', co.activity_code, 'direccion', co.address, 'comuna', co.comuna, 'ciudad', co.city),
    'receptor', case when k.id is null then null else jsonb_build_object('nombre', k.name, 'id', k.doc, 'giro', k.giro, 'direccion', k.address, 'comuna', k.comuna, 'ciudad', k.city, 'correo', k.email) end,
    'items', v_items, 'totales', v_tot, 'referencia', v_ref);
  if v_err is not null then
    update public.fiscal_documents set status = 'rechazado', error = v_err, payload = v_payload, response = jsonb_build_object('simulado', true, 'aceptado', false, 'motivo', v_err),
      attempts = attempts + 1, updated_at = now() where id = d.id;
    return 'rechazado';
  end if;
  insert into public.fiscal_folios(company_id, doc_type) values (d.company_id, d.doc_type) on conflict do nothing;
  update public.fiscal_folios set next = next + 1 where company_id = d.company_id and doc_type = d.doc_type returning next - 1 into v_folio;
  update public.fiscal_documents set status = 'aceptado', folio = v_folio,
    control_number = case when co.country = 'VE' then '00-' || lpad(v_folio::text, 8, '0') else null end,
    issued_at = now(), error = null, payload = v_payload,
    response = jsonb_build_object('simulado', true, 'aceptado', true, 'folio', v_folio, 'timbre', 'SIMULADO-SIN-VALIDEZ-TRIBUTARIA'),
    attempts = attempts + 1, updated_at = now() where id = d.id;
  return 'aceptado';
end $$;
revoke all on function public._fiscal_simulate(uuid) from public, anon, authenticated;

-- procesa los documentos pendientes (lo llama la tarea programada y, al vender, la app para el documento recién creado)
create or replace function public.fiscal_process(p_limit int default 50) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id, provider from public.fiscal_documents where status = 'pendiente' order by created_at limit greatest(1, least(p_limit, 500)) loop
    if r.provider = 'simulador' then perform public._fiscal_simulate(r.id); n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.fiscal_process(int) from public, anon, authenticated;

-- el usuario pide emitir ya el documento de una venta suya (o el administrador, uno de su comercio)
create or replace function public.fiscal_send(p_doc uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.fiscal_documents;
begin
  select * into d from public.fiscal_documents where id = p_doc and company_id = public.my_company();
  if d.id is null then raise exception 'Documento no encontrado'; end if;
  if not public.is_admin() and not exists (select 1 from public.sales s where s.id = d.sale_id and s.user_id = auth.uid()) then raise exception 'No tienes permiso para esta acción'; end if;
  if d.status = 'pendiente' and d.provider = 'simulador' then perform public._fiscal_simulate(d.id); end if;
  select * into d from public.fiscal_documents where id = p_doc;
  return jsonb_build_object('status', d.status, 'folio', d.folio, 'control_number', d.control_number, 'error', d.error);
end $$;

-- reintentar un documento rechazado (después de corregir los datos): solo administrador con Ventas
create or replace function public.fiscal_retry(p_doc uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.fiscal_documents;
begin
  if not public.is_admin() or not public.has_any(array['ventas','inicio']) then raise exception 'No tienes permiso para esta acción'; end if;
  select * into d from public.fiscal_documents where id = p_doc and company_id = public.my_company();
  if d.id is null then raise exception 'Documento no encontrado'; end if;
  if d.status <> 'rechazado' then raise exception 'Solo se reintentan documentos rechazados'; end if;
  update public.fiscal_documents set status = 'pendiente', updated_at = now() where id = d.id;
  perform public._log(d.company_id, 'Reintentó el documento fiscal de ' || coalesce((select number from public.sales where id = d.sale_id), (select number from public.credit_notes where id = d.credit_note_id)));
  return public.fiscal_send(p_doc);
end $$;
revoke all on function public.fiscal_send(uuid), public.fiscal_retry(uuid) from public, anon;
grant execute on function public.fiscal_send(uuid), public.fiscal_retry(uuid) to authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'documentos-fiscales';
select cron.schedule('documentos-fiscales', '* * * * *', 'select public.fiscal_process(100)');

-- ===== ventas: tipo de documento =====
do $$
declare d text;
begin
  d := pg_get_functiondef('public.register_sale(jsonb)'::regprocedure);
  if position('/*fiscal*/' in d) = 0 then
    -- validar el tipo de documento según el país y la emisión activa
    d := replace(d, E'  v_total := v_sub + v_iva;\n',
      E'  v_total := v_sub + v_iva;\n' ||
      E'  /*fiscal*/ v_doc := case when co.fiscal_provider is null then ''nota'' when co.country = ''CL'' then coalesce(nullif(p->>''doc_type'',''''), ''boleta'') else ''factura'' end;\n' ||
      E'  if co.fiscal_provider is not null and co.country = ''CL'' and v_doc not in (''boleta'',''factura'') then raise exception ''Tipo de documento no válido''; end if;\n' ||
      E'  if v_doc = ''factura'' and co.country = ''CL'' then\n' ||
      E'    if v_cust.id is null then raise exception ''Para emitir factura selecciona un cliente''; end if;\n' ||
      E'    if not public._rut_ok(v_cust.doc) then raise exception ''El RUT del cliente no es válido''; end if;\n' ||
      E'    if coalesce(v_cust.giro,'''') = '''' or coalesce(v_cust.address,'''') = '''' then raise exception ''La factura necesita giro y dirección del cliente''; end if;\n' ||
      E'  end if;\n');
    d := replace(d, 'v_tax numeric;', 'v_tax numeric; v_doc text;');
    d := replace(d, 'change_amount, change_currency, rate, client_ref)', 'change_amount, change_currency, rate, client_ref, doc_type)');
    d := replace(d, 'v_rate, (p->>''client_ref'')::uuid)', 'v_rate, (p->>''client_ref'')::uuid, v_doc)');
    d := replace(d, E'  return jsonb_build_object(''id'', v_sale, ''number'', v_num,', E'  return jsonb_build_object(''id'', v_sale, ''number'', v_num, ''doc_type'', v_doc, ''fiscal_id'', (select id from public.fiscal_documents where sale_id = v_sale),');
    if position('/*fiscal*/' in d) = 0 or position('client_ref, doc_type)' in d) = 0 or position('uuid, v_doc)' in d) = 0 or position('''fiscal_id''' in d) = 0 then
      raise exception 'No se pudo ajustar register_sale'; end if;
    execute d;
  end if;
end $$;

-- ===== configuración: datos fiscales del comercio (administrador) =====
do $$
declare d text;
begin
  d := pg_get_functiondef('public.update_settings(jsonb)'::regprocedure);
  if position('legal_name' in d) = 0 then
    d := replace(d, 'show_receipt = coalesce((p->>''show_receipt'')::boolean, show_receipt)',
      'show_receipt = coalesce((p->>''show_receipt'')::boolean, show_receipt),' || chr(10) ||
      '    legal_name = coalesce(p->>''legal_name'', legal_name), giro = coalesce(p->>''giro'', giro), activity_code = coalesce(p->>''activity_code'', activity_code),' || chr(10) ||
      '    comuna = coalesce(p->>''comuna'', comuna), city = coalesce(p->>''city'', city)');
    if position('legal_name' in d) = 0 then raise exception 'No se pudo ajustar update_settings'; end if;
    execute d;
  end if;
end $$;

-- ===== super admin: activar la emisión (por ahora, el simulador) =====
do $$
declare d text;
begin
  d := pg_get_functiondef('public.update_company(uuid,jsonb)'::regprocedure);
  if position('fiscal_provider' in d) = 0 then
    d := replace(d, 'show_receipt = coalesce((p->>''show_receipt'')::boolean, show_receipt)',
      'show_receipt = coalesce((p->>''show_receipt'')::boolean, show_receipt),' || chr(10) ||
      '    fiscal_provider = case when p ? ''fiscal_provider'' then nullif(p->>''fiscal_provider'', '''') else fiscal_provider end');
    if position('fiscal_provider' in d) = 0 then raise exception 'No se pudo ajustar update_company'; end if;
    execute d;
  end if;
end $$;
