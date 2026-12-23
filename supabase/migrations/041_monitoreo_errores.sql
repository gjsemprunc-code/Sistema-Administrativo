-- 041 · Monitoreo de errores y salud del sistema (sin servicios externos).
-- · client_errors: errores de la aplicación en el navegador de cada usuario. Solo el super admin los lee.
--   No se guarda lo que el usuario escribió: el mensaje y la traza se recortan y se ocultan correos y números largos.
-- · log_client_error: la aplicación registra un error. El comercio y el usuario salen de la sesión.
--   El mismo error del mismo usuario dentro de una hora suma 1 al contador; tope de 20 registros por usuario y hora.
-- · platform_health: resumen para el super admin (errores, documentos fiscales atrasados, tareas programadas fallidas).
-- · Limpieza diaria: se borran los errores de más de 90 días.

create table public.client_errors (
  id bigint generated always as identity primary key,
  company_id uuid references public.companies(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  fingerprint text not null,
  message text not null check (length(message) <= 500),
  stack text check (length(stack) <= 2000),
  route text check (length(route) <= 60),
  app_version text check (length(app_version) <= 40),
  user_agent text check (length(user_agent) <= 160),
  count int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index client_errors_user_first on public.client_errors(user_id, first_at);
create index client_errors_last on public.client_errors(last_at);
alter table public.client_errors enable row level security;
create policy client_errors_super_read on public.client_errors for select to authenticated using (public.is_super());
revoke all on public.client_errors from anon;
revoke insert, update, delete, truncate on public.client_errors from authenticated;
-- lectura explícita (producción no la da por defecto en tablas nuevas); la política deja ver solo al super admin
grant select on public.client_errors to authenticated;

-- oculta correos, números largos (RUT, RIF, cédulas, teléfonos, montos) y recorta
create or replace function public._scrub(p text, p_len int) returns text
language sql immutable set search_path = '' as $$
  select nullif(left(regexp_replace(regexp_replace(coalesce(p, ''),
    '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+', '<correo>', 'g'),
    '\d[\d.,-]{5,}\d', '<n>', 'g'), p_len), '')
$$;
revoke all on function public._scrub(text, int) from public, anon, authenticated;

create or replace function public.log_client_error(p_message text, p_stack text default null, p_route text default null,
  p_version text default null, p_agent text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me record; v_msg text; v_stack text; v_fp text; v_used int;
begin
  select id, company_id from public.profiles where id = auth.uid() and active into me;
  if me.id is null then raise exception 'Sin sesión'; end if;
  v_msg := coalesce(public._scrub(p_message, 500), 'Error sin mensaje');
  v_stack := public._scrub(p_stack, 2000);
  -- tope por usuario y hora (los repetidos también cuentan)
  select coalesce(sum(count), 0) into v_used from public.client_errors where user_id = me.id and first_at > now() - interval '1 hour';
  if v_used >= 20 then return false; end if;
  v_fp := md5(v_msg || '|' || coalesce(split_part(v_stack, E'\n', 1), ''));
  update public.client_errors set count = count + 1, last_at = now(),
      route = coalesce(left(p_route, 60), route), app_version = coalesce(left(p_version, 40), app_version)
    where id = (select id from public.client_errors where user_id = me.id and fingerprint = v_fp and first_at > now() - interval '1 hour' order by id desc limit 1);
  if not found then
    insert into public.client_errors(company_id, user_id, fingerprint, message, stack, route, app_version, user_agent)
      values (me.company_id, me.id, v_fp, v_msg, v_stack, left(p_route, 60), left(p_version, 40), left(p_agent, 160));
  end if;
  return true;
end $$;
revoke all on function public.log_client_error(text, text, text, text, text) from public, anon;
grant execute on function public.log_client_error(text, text, text, text, text) to authenticated;

create or replace function public.platform_health() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_errors jsonb; v_jobs jsonb;
begin
  if not public.is_super() then raise exception 'Solo el administrador de la plataforma puede ver la salud del sistema'; end if;
  select coalesce(jsonb_agg(x order by x->>'last_at' desc), '[]') into v_errors from (
    select jsonb_build_object('message', min(e.message), 'route', max(e.route), 'version', max(e.app_version),
      'count', sum(e.count), 'users', count(distinct e.user_id), 'companies', count(distinct e.company_id),
      'company', case when count(distinct e.company_id) = 1 then (select name from public.companies where id = min(e.company_id::text)::uuid) end,
      'stack', min(e.stack), 'last_at', max(e.last_at)) x
    from public.client_errors e where e.last_at > now() - interval '24 hours'
    group by e.fingerprint order by max(e.last_at) desc limit 20) t;
  -- tareas programadas: fallas de las últimas 24 horas y última corrida correcta
  select coalesce(jsonb_agg(jsonb_build_object('job', j.jobname,
      'failed_24h', (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'failed' and d.start_time > now() - interval '24 hours'),
      'last_ok', (select max(d.end_time) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'succeeded'),
      'last_error', (select left(d.return_message, 200) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'failed' order by d.start_time desc limit 1))
    order by j.jobname), '[]') into v_jobs
  from cron.job j where j.jobname in ('documentos-fiscales', 'tasa-bcv', 'limpiar-errores');
  return jsonb_build_object(
    'errors_24h', (select coalesce(sum(count), 0) from public.client_errors where last_at > now() - interval '24 hours'),
    'errors', v_errors,
    'fiscal_late', (select count(*) from public.fiscal_documents where status = 'pendiente' and created_at < now() - interval '15 minutes'),
    'fiscal_oldest', (select min(created_at) from public.fiscal_documents where status = 'pendiente' and created_at < now() - interval '15 minutes'),
    'fiscal_rejected_24h', (select count(*) from public.fiscal_documents where status = 'rechazado' and updated_at > now() - interval '24 hours'),
    'jobs', v_jobs);
end $$;
revoke all on function public.platform_health() from public, anon;
grant execute on function public.platform_health() to authenticated;

select cron.schedule('limpiar-errores', '17 7 * * *', $$delete from public.client_errors where last_at < now() - interval '90 days'$$);
