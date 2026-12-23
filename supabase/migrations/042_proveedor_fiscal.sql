-- 042 · Base para proveedores fiscales reales (Chile: proveedor de DTE; Venezuela: imprenta digital).
-- · Registro de proveedores (fiscal_providers): lo llena la migración de cada adaptador. Aquí solo va el adaptador
--   "prueba" (formato común); su único proveedor, prueba_local, existe solo en la base local y en CI.
-- · Cuenta fiscal por comercio (fiscal_accounts): proveedor, ambiente (certificación o producción) y datos de la cuenta.
--   La clave del proveedor se guarda cifrada en Supabase Vault; nunca se devuelve, solo sus últimos 4 caracteres.
-- · Envío en dos tiempos con pg_net: se envía el documento y en la pasada siguiente se lee la respuesta.
--   Cada documento viaja con su id como clave de idempotencia: un reintento nunca emite dos veces.
-- · Datos del documento en un formato común (_fiscal_payload), compartido con el simulador.

-- Nota de seguridad: la clave viaja en la cola de pg_net (net.http_request_queue) solo hasta que el servidor envía la
-- petición (milisegundos) y no se guarda en la respuesta. El esquema net no está expuesto en la API de Supabase.

-- ===== registro de proveedores =====
create table if not exists public.fiscal_providers (
  code text primary key check (code ~ '^[a-z0-9_]{3,30}$'),
  name text not null,
  country text not null check (country in ('VE','CL')),
  adapter text not null check (adapter ~ '^[a-z0-9_]{3,30}$'),        -- funciones _fiscal_<adapter>_req / _res
  url_cert text not null, url_prod text not null,
  auth_header text not null default 'Authorization', auth_prefix text not null default 'Bearer ',
  check ((url_cert ~ '^https://[a-z0-9.-]+(/|$)' and url_prod ~ '^https://[a-z0-9.-]+(/|$)') or code = 'prueba_local')
);
alter table public.fiscal_providers enable row level security;
revoke all on public.fiscal_providers from anon, authenticated;

-- ===== cuenta fiscal de cada comercio =====
create table if not exists public.fiscal_accounts (
  company_id uuid primary key references public.companies(id) on delete cascade,
  provider text not null references public.fiscal_providers(code),
  environment text not null default 'certificacion' check (environment in ('certificacion','produccion')),
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object' and length(settings::text) <= 2000),
  secret_id uuid, secret_hint text,
  updated_at timestamptz not null default now(), updated_by uuid references auth.users(id)
);
alter table public.fiscal_accounts enable row level security;
revoke all on public.fiscal_accounts from anon, authenticated;

-- ===== documentos: envío pendiente de respuesta, ambiente y PDF oficial =====
alter table public.fiscal_documents add column if not exists request_id bigint;
alter table public.fiscal_documents add column if not exists sent_at timestamptz;
alter table public.fiscal_documents add column if not exists environment text;
alter table public.fiscal_documents add column if not exists pdf_url text check (pdf_url is null or pdf_url ~ '^https://');
create index if not exists fiscal_documents_en_vuelo on public.fiscal_documents(sent_at) where request_id is not null;

-- ===== el comercio solo usa un proveedor real con su cuenta configurada =====
alter table public.companies drop constraint if exists companies_fiscal_provider_check;
create or replace function public._fiscal_provider_ok() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.fiscal_provider is null or new.fiscal_provider in ('simulador','simulador_caida') then return new; end if;
  if not exists (select 1 from public.fiscal_accounts a join public.fiscal_providers p on p.code = a.provider
                 where a.company_id = new.id and a.provider = new.fiscal_provider and p.country = new.country and a.secret_id is not null) then
    raise exception 'Configura primero la cuenta del proveedor fiscal de este comercio (proveedor del mismo país y su clave)';
  end if;
  return new;
end $$;
drop trigger if exists companies_fiscal_provider_ok on public.companies;
create trigger companies_fiscal_provider_ok before insert or update of fiscal_provider, country on public.companies
  for each row execute function public._fiscal_provider_ok();

-- ===== datos del documento en formato común + validaciones (simulador y proveedores reales) =====
create or replace function public._fiscal_payload(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d public.fiscal_documents; co public.companies; k public.customers; v_sale uuid; v_err text; v_items jsonb; v_tot jsonb; v_ref jsonb; v_br jsonb;
begin
  select * into d from public.fiscal_documents where id = p_id;
  select * into co from public.companies where id = d.company_id;
  if d.sale_id is not null then
    select s.customer_id, jsonb_build_object('numero', s.number, 'fecha', s.created_at, 'neto', s.subtotal, 'iva', s.iva, 'total', s.total) into k.id, v_tot from public.sales s where s.id = d.sale_id;
    select coalesce(jsonb_agg(jsonb_build_object('nombre', i.name, 'cantidad', i.qty, 'precio_neto', i.price, 'tasa_iva', i.tax_rate)), '[]') into v_items from public.sale_items i where i.sale_id = d.sale_id;
  else
    select n.sale_id, n.customer_id, jsonb_build_object('numero', n.number, 'fecha', n.created_at, 'neto', n.subtotal, 'iva', n.iva, 'total', n.total, 'motivo', n.reason) into v_sale, k.id, v_tot from public.credit_notes n where n.id = d.credit_note_id;
    select coalesce(jsonb_agg(jsonb_build_object('nombre', i.name, 'cantidad', i.qty, 'precio_neto', i.price, 'tasa_iva', i.tax_rate)), '[]') into v_items from public.credit_note_items i where i.credit_note_id = d.credit_note_id;
    select jsonb_build_object('tipo', f.doc_type, 'folio', f.folio, 'numero_control', f.control_number) into v_ref from public.fiscal_documents f where f.sale_id = v_sale and f.doc_type <> 'nota_credito' and f.status <> 'anulado' order by f.created_at desc limit 1;
  end if;
  if d.own_customer then k := null; k.id := d.customer_id; end if;
  if d.voids is not null then
    v_tot := v_tot || jsonb_build_object('motivo', d.reason);
    select jsonb_build_object('tipo', f.doc_type, 'folio', f.folio, 'numero_control', f.control_number) into v_ref from public.fiscal_documents f where f.id = d.voids;
  elsif d.replaces is not null then
    select jsonb_build_object('reemplaza', f.doc_type, 'folio', f.folio, 'numero_control', f.control_number) into v_ref from public.fiscal_documents f where f.id = d.replaces;
  end if;
  if k.id is not null then select * into k from public.customers where id = k.id; end if;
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
    else null end;
  select jsonb_build_object('nombre', b.name, 'casa_matriz', b.is_main, 'direccion', coalesce(b.address, co.address), 'comuna', coalesce(b.comuna, co.comuna), 'ciudad', coalesce(b.city, co.city), 'codigo_sii', b.sii_code)
    into v_br from public.branches b
    where b.id = coalesce((select s.branch_id from public.sales s where s.id = d.sale_id), (select n.branch_id from public.credit_notes n where n.id = d.credit_note_id));
  return jsonb_build_object('error', v_err, 'payload', jsonb_build_object('pais', co.country, 'tipo', d.doc_type,
    'emisor', jsonb_build_object('razon_social', co.legal_name, 'id', co.rif, 'giro', co.giro, 'actividad', co.activity_code, 'direccion', co.address, 'comuna', co.comuna, 'ciudad', co.city, 'sucursal', v_br),
    'receptor', case when k.id is null then null else jsonb_build_object('nombre', k.name, 'id', k.doc, 'giro', k.giro, 'direccion', k.address, 'comuna', k.comuna, 'ciudad', k.city, 'correo', k.email) end,
    'items', v_items, 'totales', v_tot, 'referencia', v_ref));
end $$;
revoke all on function public._fiscal_payload(uuid) from public, anon, authenticated;

-- el simulador usa el mismo formato y validaciones (más su rechazo de prueba)
create or replace function public._fiscal_simulate(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare d public.fiscal_documents; co public.companies; v jsonb; v_err text; v_folio bigint; v_payload jsonb;
begin
  select * into d from public.fiscal_documents where id = p_id for update;
  if d.id is null or d.status not in ('pendiente','rechazado') or d.provider not in ('simulador','simulador_caida') then return coalesce(d.status, 'no existe'); end if;
  select * into co from public.companies where id = d.company_id;
  if co.fiscal_provider = 'simulador_caida' then
    update public.fiscal_documents set status = 'pendiente', error = 'El proveedor no responde (caída simulada). Se reintentará solo.',
      attempts = attempts + 1, next_try_at = now() + public._fiscal_backoff(attempts + 1), updated_at = now() where id = d.id;
    return 'pendiente';
  end if;
  v := public._fiscal_payload(d.id); v_payload := v -> 'payload';
  v_err := coalesce(v ->> 'error', case when v_payload -> 'receptor' ->> 'nombre' ilike '%RECHAZO%' then 'Rechazo simulado por el proveedor de prueba' end);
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

-- ===== adaptador "prueba": el formato común tal cual =====
-- Petición: POST <url>/documentos con {id, ambiente, cuenta, documento}. Respuesta:
-- {estado: aceptado|rechazado|pendiente, folio, numero_control, pdf_url, timbre_img, motivo}
create or replace function public._fiscal_prueba_req(p_doc public.fiscal_documents, p_payload jsonb, p_acc public.fiscal_accounts) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('path', '/documentos', 'body', jsonb_build_object('id', p_doc.id, 'ambiente', p_acc.environment, 'cuenta', p_acc.settings ->> 'cuenta', 'documento', p_payload))
$$;
create or replace function public._fiscal_prueba_res(p_status int, p_body jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when p_status between 200 and 299 and p_body ->> 'estado' in ('aceptado','rechazado','pendiente') then jsonb_build_object(
      'estado', p_body ->> 'estado', 'folio', p_body -> 'folio', 'numero_control', p_body ->> 'numero_control',
      'pdf_url', p_body ->> 'pdf_url', 'timbre_img', p_body ->> 'timbre_img', 'motivo', p_body ->> 'motivo')
    when p_status in (400, 422) then jsonb_build_object('estado', 'rechazado', 'motivo', coalesce(p_body ->> 'motivo', 'El proveedor rechazó el documento'))
    when p_status in (401, 403) then jsonb_build_object('estado', 'reintentar', 'motivo', 'El proveedor no aceptó la clave de la cuenta fiscal (revísala en el panel del administrador)')
    else jsonb_build_object('estado', 'reintentar', 'motivo', 'Respuesta inesperada del proveedor (' || p_status || ')') end
$$;
revoke all on function public._fiscal_prueba_req(public.fiscal_documents, jsonb, public.fiscal_accounts) from public, anon, authenticated;
revoke all on function public._fiscal_prueba_res(int, jsonb) from public, anon, authenticated;

-- ===== envío a un proveedor real, en dos tiempos =====
-- p_send: enviar si no hay un envío esperando respuesta. Sin p_send solo se lee la respuesta del envío en curso.
create or replace function public._fiscal_dispatch(p_id uuid, p_send boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare d public.fiscal_documents; a public.fiscal_accounts; pv public.fiscal_providers; v jsonb; v_req jsonb; v_res jsonb; rs record;
  v_key text; v_body jsonb; v_folio bigint; v_pdf text; v_img text; v_found boolean;
begin
  select * into d from public.fiscal_documents where id = p_id for update skip locked;
  if d.id is null or d.status <> 'pendiente' or d.provider in ('simulador','simulador_caida') then return coalesce(d.status, 'ocupado'); end if;
  select * into a from public.fiscal_accounts where company_id = d.company_id;
  select * into pv from public.fiscal_providers where code = d.provider;

  -- 1) hay un envío esperando respuesta
  if d.request_id is not null then
    select status_code, content, timed_out, error_msg into rs from net._http_response where id = d.request_id;
    v_found := found;
    if not v_found and d.sent_at > now() - interval '90 seconds' then return 'pendiente'; end if;   -- aún no responde
    if not v_found or rs.timed_out or rs.error_msg is not null or rs.status_code is null or rs.status_code >= 500 or rs.status_code = 429 then
      update public.fiscal_documents set request_id = null, error = 'El proveedor no responde' || case when v_found and rs.status_code is not null then ' (' || rs.status_code || ')' else '' end || '. Se reintentará solo.',
        next_try_at = now() + public._fiscal_backoff(attempts), updated_at = now() where id = d.id;
      return 'pendiente';
    end if;
    begin v_body := rs.content::jsonb; exception when others then v_body := jsonb_build_object('texto', left(rs.content, 500)); end;
    if jsonb_typeof(v_body) <> 'object' then v_body := jsonb_build_object('valor', v_body); end if;
    execute format('select public.%I($1, $2)', '_fiscal_' || pv.adapter || '_res') using rs.status_code, v_body into v_res;
    v_body := v_body - 'timbre_img';                                                  -- la imagen no se repite en la respuesta guardada
    v_folio := case when jsonb_typeof(v_res -> 'folio') = 'number' or (v_res ->> 'folio') ~ '^\d{1,18}$' then (v_res ->> 'folio')::bigint end;
    if v_res ->> 'estado' = 'aceptado' and v_folio is null and coalesce(v_res ->> 'numero_control', '') = '' then   -- sin folio no hay documento válido
      v_res := jsonb_build_object('estado', 'reintentar', 'motivo', 'El proveedor aceptó el documento sin folio ni número de control');
    end if;
    if v_res ->> 'estado' = 'aceptado' then
      v_pdf := case when v_res ->> 'pdf_url' ~ '^https://[^\s"<>]+$' and length(v_res ->> 'pdf_url') <= 500 then v_res ->> 'pdf_url' end;
      v_img := case when v_res ->> 'timbre_img' ~ '^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$' and length(v_res ->> 'timbre_img') <= 60000 then v_res ->> 'timbre_img' end;
      update public.fiscal_documents set status = 'aceptado', request_id = null, folio = v_folio, control_number = left(v_res ->> 'numero_control', 40),
        pdf_url = v_pdf, issued_at = now(), error = null, response = v_body || case when v_img is not null then jsonb_build_object('timbre_img', v_img) else '{}' end,
        updated_at = now() where id = d.id;
      return 'aceptado';
    elsif v_res ->> 'estado' = 'rechazado' then
      update public.fiscal_documents set status = 'rechazado', request_id = null, error = left(coalesce(v_res ->> 'motivo', 'El proveedor rechazó el documento'), 300),
        response = v_body, updated_at = now() where id = d.id;
      return 'rechazado';
    elsif v_res ->> 'estado' = 'pendiente' then                                         -- el proveedor aún lo procesa: se consulta de nuevo
      update public.fiscal_documents set request_id = null, error = 'El proveedor está procesando el documento.', response = v_body,
        next_try_at = now() + interval '1 minute', updated_at = now() where id = d.id;
      return 'pendiente';
    else
      update public.fiscal_documents set request_id = null, error = left(coalesce(v_res ->> 'motivo', 'Respuesta inesperada del proveedor'), 300) || '. Se reintentará solo.',
        response = v_body, next_try_at = now() + public._fiscal_backoff(attempts), updated_at = now() where id = d.id;
      return 'pendiente';
    end if;
  end if;

  -- 2) enviar
  if not p_send then return 'pendiente'; end if;
  if a.company_id is null or pv.code is null or a.provider <> d.provider or a.secret_id is null then
    update public.fiscal_documents set error = 'Falta la cuenta del proveedor fiscal del comercio. Se reintentará solo.', attempts = attempts + 1,
      next_try_at = now() + public._fiscal_backoff(attempts + 1), updated_at = now() where id = d.id;
    return 'pendiente';
  end if;
  v := public._fiscal_payload(d.id);
  if v ->> 'error' is not null then
    update public.fiscal_documents set status = 'rechazado', error = v ->> 'error', payload = v -> 'payload', attempts = attempts + 1, updated_at = now() where id = d.id;
    return 'rechazado';
  end if;
  execute format('select public.%I($1, $2, $3)', '_fiscal_' || pv.adapter || '_req') using d, v -> 'payload', a into v_req;
  select decrypted_secret into v_key from vault.decrypted_secrets where id = a.secret_id;
  update public.fiscal_documents set payload = v -> 'payload', environment = a.environment, attempts = attempts + 1, sent_at = now(), next_try_at = now(), updated_at = now(),
    request_id = net.http_post(
      url := (case a.environment when 'produccion' then pv.url_prod else pv.url_cert end) || (v_req ->> 'path'),
      body := v_req -> 'body',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Idempotency-Key', d.id::text, pv.auth_header, pv.auth_prefix || coalesce(v_key, '')),
      timeout_milliseconds := 20000)
  where id = d.id;
  return 'enviado';
end $$;
revoke all on function public._fiscal_dispatch(uuid, boolean) from public, anon, authenticated;

-- ===== la tarea de cada minuto: simulador, envíos nuevos y respuestas =====
create or replace function public.fiscal_process(p_limit integer default 50) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id, provider from public.fiscal_documents
           where status = 'pendiente' and (next_try_at <= now() or request_id is not null)
           order by created_at limit greatest(1, least(p_limit, 500)) loop
    if r.provider in ('simulador','simulador_caida') then perform public._fiscal_simulate(r.id); n := n + 1;
    else
      begin perform public._fiscal_dispatch(r.id, true); n := n + 1;
      exception when others then                                                        -- un documento con problemas no detiene a los demás
        update public.fiscal_documents set request_id = null, error = left('Error interno al enviar: ' || sqlerrm, 300), attempts = attempts + 1,
          next_try_at = now() + public._fiscal_backoff(attempts + 1), updated_at = now() where id = r.id;
      end;
    end if;
  end loop;
  return n;
end $$;

-- ===== desde la venta: "Reintentar ahora" envía sin esperar; la pantalla consulta cada pocos segundos (fiscal_check) =====
create or replace function public._fiscal_can(p_doc uuid) returns public.fiscal_documents
language plpgsql stable security definer set search_path = '' as $$
declare d public.fiscal_documents;
begin
  select * into d from public.fiscal_documents where id = p_doc and company_id = public.my_company();
  if d.id is null then raise exception 'Documento no encontrado'; end if;
  if not public.has_role(array['admin','supervisor']) and not exists (select 1 from public.sales s where s.id = d.sale_id and s.user_id = auth.uid())
     and not exists (select 1 from public.credit_notes n join public.sales s on s.id = n.sale_id where n.id = d.credit_note_id and s.user_id = auth.uid()) then
    raise exception 'No tienes permiso para esta acción'; end if;
  return d;
end $$;
revoke all on function public._fiscal_can(uuid) from public, anon, authenticated;

create or replace function public.fiscal_send(p_doc uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.fiscal_documents;
begin
  d := public._fiscal_can(p_doc);
  if d.status = 'pendiente' and d.provider in ('simulador','simulador_caida') then perform public._fiscal_simulate(d.id);
  elsif d.status = 'pendiente' then perform public._fiscal_dispatch(d.id, true); end if;
  select * into d from public.fiscal_documents where id = p_doc;
  return jsonb_build_object('status', d.status, 'folio', d.folio, 'control_number', d.control_number, 'error', d.error);
end $$;

create or replace function public.fiscal_check(p_doc uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d public.fiscal_documents;
begin
  d := public._fiscal_can(p_doc);
  -- lee la respuesta del envío en curso; si no hay envío y ya toca (respeta la espera entre reintentos), envía
  if d.status = 'pendiente' and d.provider not in ('simulador','simulador_caida') then perform public._fiscal_dispatch(d.id, d.request_id is null and d.next_try_at <= now()); end if;
  select * into d from public.fiscal_documents where id = p_doc;
  return jsonb_build_object('status', d.status, 'folio', d.folio, 'control_number', d.control_number, 'error', d.error);
end $$;
revoke all on function public.fiscal_check(uuid) from public, anon;
grant execute on function public.fiscal_check(uuid) to authenticated;

-- ===== super admin: cuenta fiscal del comercio =====
create or replace function public.fiscal_providers_list(p_country text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_super() then raise exception 'No tienes permiso para esta acción'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', code, 'name', name) order by name) from public.fiscal_providers where country = p_country), '[]');
end $$;

create or replace function public.fiscal_account_get(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.fiscal_accounts;
begin
  if not public.is_super() then raise exception 'No tienes permiso para esta acción'; end if;
  select * into a from public.fiscal_accounts where company_id = p_company;
  if a.company_id is null then return null; end if;
  return jsonb_build_object('provider', a.provider, 'environment', a.environment, 'settings', a.settings,
    'has_secret', a.secret_id is not null, 'secret_hint', a.secret_hint, 'updated_at', a.updated_at);
end $$;

create or replace function public.fiscal_account_set(p_company uuid, p_provider text, p_environment text, p_settings jsonb, p_secret text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare co public.companies; pv public.fiscal_providers; a public.fiscal_accounts; v_sid uuid; v_secret text := nullif(trim(coalesce(p_secret, '')), '');
begin
  if not public.is_super() then raise exception 'Solo el administrador de la plataforma configura la cuenta fiscal'; end if;
  select * into co from public.companies where id = p_company;
  if co.id is null then raise exception 'Comercio no encontrado'; end if;
  select * into pv from public.fiscal_providers where code = p_provider;
  if pv.code is null or pv.country <> co.country then raise exception 'Proveedor fiscal no disponible para este país'; end if;
  if coalesce(p_environment, '') not in ('certificacion','produccion') then raise exception 'Ambiente no válido'; end if;
  if p_settings is not null and (jsonb_typeof(p_settings) <> 'object' or length(p_settings::text) > 2000) then raise exception 'Datos de la cuenta no válidos'; end if;
  if v_secret is not null and (length(v_secret) < 8 or length(v_secret) > 4000) then raise exception 'La clave del proveedor debe tener entre 8 y 4000 caracteres'; end if;
  select * into a from public.fiscal_accounts where company_id = p_company for update;
  if a.secret_id is null and v_secret is null then raise exception 'Ingresa la clave del proveedor'; end if;
  if v_secret is not null then
    if a.secret_id is not null then perform vault.update_secret(a.secret_id, v_secret); v_sid := a.secret_id;
    else v_sid := vault.create_secret(v_secret, 'fiscal:' || p_company::text, 'Clave del proveedor fiscal del comercio'); end if;
  end if;
  insert into public.fiscal_accounts(company_id, provider, environment, settings, secret_id, secret_hint, updated_at, updated_by)
    values (p_company, p_provider, p_environment, coalesce(p_settings, '{}'), v_sid, right(v_secret, 4), now(), auth.uid())
  on conflict (company_id) do update set provider = excluded.provider, environment = excluded.environment, settings = coalesce(p_settings, fiscal_accounts.settings),
    secret_id = coalesce(v_sid, fiscal_accounts.secret_id), secret_hint = coalesce(right(v_secret, 4), fiscal_accounts.secret_hint), updated_at = now(), updated_by = auth.uid();
  perform public._log(p_company, 'Configuró la cuenta fiscal: ' || pv.name || ', ambiente de ' || case p_environment when 'produccion' then 'producción' else 'certificación' end
    || case when v_secret is not null then ', clave nueva terminada en ' || right(v_secret, 4) else '' end);
  return public.fiscal_account_get(p_company);
end $$;

revoke all on function public.fiscal_providers_list(text) from public, anon;
revoke all on function public.fiscal_account_get(uuid) from public, anon;
revoke all on function public.fiscal_account_set(uuid, text, text, jsonb, text) from public, anon;
grant execute on function public.fiscal_providers_list(text) to authenticated;
grant execute on function public.fiscal_account_get(uuid) to authenticated;
grant execute on function public.fiscal_account_set(uuid, text, text, jsonb, text) to authenticated;
