-- 014 · Tasa BCV automática.
-- El servidor consulta la tasa oficial cada 30 minutos (pg_cron + pg_net) y la aplica a los comercios
-- que la tienen en modo automático (por defecto). Si el administrador la escribe a mano, queda en manual.
-- Fuente: ve.dolarapi.com (publica la tasa oficial del BCV; la página del BCV no permite consultas seguras).

create extension if not exists pg_net;
create extension if not exists pg_cron;

alter table public.companies add column if not exists rate_auto boolean not null default true;

-- historial de la tasa oficial (de la plataforma, no de un comercio)
create table if not exists public.bcv_rates (
  id bigint generated always as identity primary key,
  rate numeric(14,4) not null check (rate > 0),
  valid_date date,
  source text not null default 've.dolarapi.com',
  fetched_at timestamptz not null default now()
);
alter table public.bcv_rates enable row level security;
revoke all on public.bcv_rates from anon, authenticated;
grant select on public.bcv_rates to authenticated;
drop policy if exists bcv_rates_read on public.bcv_rates;
create policy bcv_rates_read on public.bcv_rates for select to authenticated using (true);

create table if not exists public.bcv_requests (request_id bigint primary key, created_at timestamptz not null default now());
alter table public.bcv_requests enable row level security;
revoke all on public.bcv_requests from anon, authenticated;

-- aplica la tasa a los comercios en modo automático
create or replace function public._apply_rate(p_rate numeric) returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0; c record;
begin
  for c in select id from public.companies where rate_auto and (rate is distinct from round(p_rate, 4)) loop
    update public.companies set rate = round(p_rate, 4), rate_at = now() where id = c.id;
    insert into public.audit_log(company_id, user_id, action) values (c.id, null, 'Tasa BCV actualizada automáticamente: Bs ' || to_char(round(p_rate, 2), 'FM999G999G990D00'));
    n := n + 1;
  end loop;
  return n;
end $$;

-- procesa las respuestas recibidas y lanza una consulta nueva
create or replace function public.bcv_tick() returns text
language plpgsql security definer set search_path = '' as $$
declare r record; j jsonb; v numeric; d date; last numeric; out text := '';
begin
  for r in select q.request_id, h.status_code, h.content from public.bcv_requests q
           join net._http_response h on h.id = q.request_id order by q.request_id loop
    begin
      if r.status_code = 200 then
        j := r.content::jsonb; v := (j->>'promedio')::numeric; d := left(j->>'fechaActualizacion', 10)::date;
        select rate into last from public.bcv_rates order by id desc limit 1;
        if v is null or v <= 0 then out := out || 'sin valor; ';
        elsif last is not null and (v > last * 1.5 or v < last / 1.5) then out := out || 'valor descartado ' || v || '; ';
        else
          if last is distinct from v then insert into public.bcv_rates(rate, valid_date) values (v, d); end if;
          out := out || 'tasa ' || v || ', comercios actualizados ' || public._apply_rate(v) || '; ';
        end if;
      else out := out || 'respuesta ' || coalesce(r.status_code::text, 'sin conexión') || '; ';
      end if;
    exception when others then out := out || 'error ' || sqlerrm || '; ';
    end;
    delete from public.bcv_requests where request_id = r.request_id;
  end loop;
  delete from public.bcv_requests where created_at < now() - interval '1 hour';   -- consultas que nunca respondieron
  insert into public.bcv_requests(request_id) select net.http_get('https://ve.dolarapi.com/v1/dolares/oficial', timeout_milliseconds := 15000);
  return coalesce(nullif(out, ''), 'consulta enviada');
end $$;
revoke all on function public.bcv_tick(), public._apply_rate(numeric) from public, anon, authenticated;

-- cada 30 minutos
select cron.unschedule(jobid) from cron.job where jobname = 'tasa-bcv';
select cron.schedule('tasa-bcv', '*/30 * * * *', 'select public.bcv_tick()');

-- tasa a mano: deja el comercio en modo manual
create or replace function public.set_rate(p_rate numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company();
begin
  if not public.is_admin() then raise exception 'No tienes permiso para esta acción'; end if;
  if p_rate is null or p_rate <= 0 then raise exception 'Escribe una tasa válida'; end if;
  update public.companies set rate = round(p_rate, 4), rate_at = now(), rate_auto = false where id = v_c;
  perform public._log(v_c, 'Cambió la tasa a mano a Bs ' || to_char(round(p_rate,2), 'FM999G999G990D00') || ' (tasa automática desactivada)');
end $$;

-- volver a la tasa automática (aplica de inmediato la última tasa oficial)
create or replace function public.set_rate_auto(p_on boolean) returns numeric
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); v numeric;
begin
  if not public.is_admin() then raise exception 'No tienes permiso para esta acción'; end if;
  update public.companies set rate_auto = p_on where id = v_c;
  if p_on then
    select rate into v from public.bcv_rates order by id desc limit 1;
    if v is not null then update public.companies set rate = v, rate_at = now() where id = v_c; end if;
    perform public._log(v_c, 'Activó la tasa BCV automática' || coalesce(' (Bs ' || to_char(round(v,2), 'FM999G999G990D00') || ')', ''));
  else perform public._log(v_c, 'Desactivó la tasa BCV automática');
  end if;
  return v;
end $$;
revoke all on function public.set_rate_auto(boolean) from public, anon;
grant execute on function public.set_rate_auto(boolean) to authenticated;
