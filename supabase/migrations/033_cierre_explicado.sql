-- 033 · Fase 2, paso 1: cierre de caja con diferencia exige explicación (caso QA-008).
-- La explicación viaja en p_counted->>'nota' (no cambian las firmas de close_shift ni force_close_shift) y queda en shifts.note.
-- Hay diferencia si el efectivo no cuadra (tolerancia de redondeo: $10 en Chile, 0,01 en Venezuela) o si otro método contado
-- difiere de lo esperado en 0,01 o más.

alter table public.shifts add column if not exists note text check (note is null or length(note) <= 500);

-- texto con las diferencias de un cierre ('' si cuadra)
create or replace function public._shift_diffs(p_company uuid, e jsonb, k jsonb) returns text
language sql stable set search_path = '' as $$
  select coalesce(string_agg(l || ': ' || case when d < 0 then 'faltan ' else 'sobran ' end || abs(round(d, 2)), ', '), '') from (
    select case when c.country = 'CL' then 'efectivo' else 'efectivo $' end l, coalesce((k->>'usd')::numeric, 0) - coalesce((e->>'usd')::numeric, 0) d,
           case when c.country = 'CL' then 10 else 0.01 end tol
      from public.companies c where c.id = p_company
    union all
    select 'efectivo Bs', coalesce((k->>'ves')::numeric, 0) - coalesce((e->>'ves')::numeric, 0), 0.01
    union all   -- transferencias, tarjetas y divisas digitales: por método si hay detalle; si no, por tipo
    select m, coalesce((k->>m)::numeric, 0) - coalesce((e->>m)::numeric, 0), 0.01 from unnest(array['pm','pos','zelle']) m
     where coalesce(e->'metodos', '{}') = '{}' and coalesce(k->'metodos', '{}') = '{}'
    union all
    select coalesce((select pm.name from public.payment_methods pm where pm.id::text = j), j),
           coalesce((k->'metodos'->>j)::numeric, (e->'metodos'->>j)::numeric, 0) - coalesce((e->'metodos'->>j)::numeric, 0), 0.01
      from (select jsonb_object_keys(coalesce(e->'metodos', '{}')) j union select jsonb_object_keys(coalesce(k->'metodos', '{}'))) q
  ) x where abs(d) >= tol
$$;
revoke all on function public._shift_diffs(uuid, jsonb, jsonb) from public, anon, authenticated;

do $$
declare d text;
begin
  d := pg_get_functiondef('public._close_shift(uuid,jsonb,uuid)'::regprocedure);
  d := replace(d, $r$  if s.id is null then raise exception 'El turno ya está cerrado'; end if;$r$,
    $r$  if s.id is null then raise exception 'El turno ya está cerrado'; end if;
  -- con diferencia la explicación es obligatoria (caso QA-008)
  if public._shift_diffs(s.company_id, e, s.counted) <> '' then
    if length(btrim(coalesce(p_counted->>'nota', ''))) < 5 then
      raise exception 'La caja no cuadra (%). Escribe una explicación de la diferencia para cerrar el turno', public._shift_diffs(s.company_id, e, s.counted);
    end if;
    update public.shifts set note = left(btrim(p_counted->>'nota'), 500) where id = s.id returning * into s;
  end if;$r$);
  d := replace(d, $r$'diff_ves', d_ves);$r$, $r$'diff_ves', d_ves, 'diffs', public._shift_diffs(s.company_id, e, s.counted), 'note', s.note);$r$);
  if d !~ 'QA-008' or d !~ '''diffs''' then raise exception '_close_shift: no se pudo adaptar'; end if;
  execute d;

  -- el registro de actividad guarda la explicación
  d := pg_get_functiondef('public.close_shift(jsonb)'::regprocedure);
  d := replace(d, $r$' / Bs ' || (r->>'diff_ves'));$r$, $r$' / Bs ' || (r->>'diff_ves') || coalesce(' · explicación: ' || (r->>'note'), ''));$r$);
  if d !~ 'explicación' then raise exception 'close_shift: no se pudo adaptar'; end if;
  execute d;
  d := pg_get_functiondef('public.force_close_shift(uuid,jsonb)'::regprocedure);
  d := replace(d, $r$' / Bs ' || (r->>'diff_ves'));$r$, $r$' / Bs ' || (r->>'diff_ves') || coalesce(' · explicación: ' || (r->>'note'), ''));$r$);
  if d !~ 'explicación' then raise exception 'force_close_shift: no se pudo adaptar'; end if;
  execute d;

  -- el reporte "Turnos y diferencias" muestra la explicación
  d := pg_get_functiondef('public.report_range(timestamptz,timestamptz)'::regprocedure);
  d := replace(d, $r$'expected', t.expected, 'counted', t.counted)$r$, $r$'expected', t.expected, 'counted', t.counted, 'note', t.note)$r$);
  if d !~ '''note'', t.note' then raise exception 'report_range: no se pudo adaptar'; end if;
  execute d;
end $$;
