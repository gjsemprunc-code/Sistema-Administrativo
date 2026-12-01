-- 022 · Documentos fiscales: contingencia (reintentos con espera creciente y simulación de caída del proveedor)
-- y documentos fiscales en los reportes.

alter table public.fiscal_documents add column if not exists next_try_at timestamptz not null default now();
alter table public.companies drop constraint if exists companies_fiscal_provider_check;
alter table public.companies add constraint companies_fiscal_provider_check check (fiscal_provider is null or fiscal_provider in ('simulador', 'simulador_caida'));
alter table public.fiscal_documents drop constraint if exists fiscal_documents_status_check;
alter table public.fiscal_documents add constraint fiscal_documents_status_check check (status in ('pendiente','aceptado','rechazado','anulado'));

-- espera entre intentos cuando el proveedor no responde: 1, 2, 5, 10, 30 y luego cada 60 minutos
create or replace function public._fiscal_backoff(p_attempts int) returns interval
language sql immutable set search_path = '' as $$
  select (case when p_attempts <= 1 then 1 when p_attempts = 2 then 2 when p_attempts = 3 then 5 when p_attempts = 4 then 10 when p_attempts = 5 then 30 else 60 end) * interval '1 minute'
$$;

-- el documento conserva el proveedor con el que nació; si el comercio tiene "simulador_caida", el simulador no responde
do $$
declare d text;
begin
  d := pg_get_functiondef('public._fiscal_simulate(uuid)'::regprocedure);
  if position('/*caida*/' in d) = 0 then
    d := replace(d, $r$or d.provider <> 'simulador' then return coalesce(d.status, 'no existe'); end if;
  select * into co from public.companies where id = d.company_id;$r$,
      $r$or d.provider not in ('simulador','simulador_caida') then return coalesce(d.status, 'no existe'); end if;
  select * into co from public.companies where id = d.company_id;
  /*caida*/ if co.fiscal_provider = 'simulador_caida' then
    update public.fiscal_documents set status = 'pendiente', error = 'El proveedor no responde (caída simulada). Se reintentará solo.',
      attempts = attempts + 1, next_try_at = now() + public._fiscal_backoff(attempts + 1), updated_at = now() where id = d.id;
    return 'pendiente';
  end if;$r$);
    if position('/*caida*/' in d) = 0 then raise exception 'No se pudo ajustar _fiscal_simulate'; end if;
    execute d;
  end if;
end $$;

-- la tarea programada respeta la espera entre intentos
create or replace function public.fiscal_process(p_limit int default 50) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id, provider from public.fiscal_documents where status = 'pendiente' and next_try_at <= now() order by created_at limit greatest(1, least(p_limit, 500)) loop
    if r.provider in ('simulador','simulador_caida') then perform public._fiscal_simulate(r.id); n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.fiscal_process(int) from public, anon, authenticated;

-- emitir ya o reintentar ignoran la espera (los pide una persona)
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fiscal_send(uuid)'::regprocedure);
  if position('simulador_caida' in d) = 0 then
    d := replace(d, $r$if d.status = 'pendiente' and d.provider = 'simulador' then$r$, $r$if d.status = 'pendiente' and d.provider in ('simulador','simulador_caida') then$r$);
    if position('simulador_caida' in d) = 0 then raise exception 'No se pudo ajustar fiscal_send'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('public.fiscal_retry(uuid)'::regprocedure);
  if position('''pendiente''' in d) = 0 or position('next_try_at' in d) = 0 then
    d := replace(d, $r$if d.status <> 'rechazado' then raise exception 'Solo se reintentan documentos rechazados'; end if;
  update public.fiscal_documents set status = 'pendiente', updated_at = now() where id = d.id;$r$,
      $r$if d.status not in ('rechazado','pendiente') then raise exception 'Solo se reintentan documentos rechazados o pendientes'; end if;
  update public.fiscal_documents set status = 'pendiente', next_try_at = now(), updated_at = now() where id = d.id;$r$);
    if position('next_try_at' in d) = 0 then raise exception 'No se pudo ajustar fiscal_retry'; end if;
    execute d;
  end if;
end $$;

-- reportes: documentos fiscales del período (con Reportes habilitado)
do $$
declare d text;
begin
  d := pg_get_functiondef('public.report_range(timestamptz, timestamptz)'::regprocedure);
  if position('''fiscal''' in d) = 0 then
    d := replace(d, $r$    'suppliers', case$r$,
      $r$    'fiscal', coalesce((select jsonb_agg(jsonb_build_object('created_at', f.created_at, 'doc_type', f.doc_type, 'status', f.status, 'provider', f.provider,
        'folio', f.folio, 'control_number', f.control_number, 'error', f.error, 'attempts', f.attempts,
        'origin', coalesce((select s.number from public.sales s where s.id = f.sale_id), (select n.number from public.credit_notes n where n.id = f.credit_note_id)),
        'customer', coalesce((select k.name from public.sales s join public.customers k on k.id = s.customer_id where s.id = f.sale_id), (select k.name from public.credit_notes n join public.customers k on k.id = n.customer_id where n.id = f.credit_note_id)),
        'total', coalesce((select s.total + s.igtf from public.sales s where s.id = f.sale_id), (select -n.total from public.credit_notes n where n.id = f.credit_note_id))) order by f.created_at)
      from public.fiscal_documents f where f.company_id = c and f.created_at >= p_from and f.created_at < p_to), '[]'),
    'suppliers', case$r$);
    if position('''fiscal''' in d) = 0 then raise exception 'No se pudo ajustar report_range'; end if;
    execute d;
  end if;
end $$;
