-- 020 · País del comercio (Venezuela o Chile).
-- Venezuela: precios en $, cobro en Bs con tasa BCV, IGTF.  Chile: solo pesos (CLP), tasa fija 1, sin IGTF,
-- IVA 19 %, total de cada venta redondeado al peso, medios: efectivo, tarjeta, transferencia y crédito de la casa.

alter table public.companies add column if not exists country text not null default 'VE';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'companies_country_check') then
    alter table public.companies add constraint companies_country_check check (country in ('VE','CL'));
  end if;
end $$;

-- la tasa BCV automática solo aplica a comercios de Venezuela
create or replace function public._apply_rate(p_rate numeric) returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0; c record;
begin
  for c in select id from public.companies where rate_auto and country = 'VE' and (rate is distinct from round(p_rate, 4)) loop
    update public.companies set rate = round(p_rate, 4), rate_at = now() where id = c.id;
    insert into public.audit_log(company_id, user_id, action) values (c.id, null, 'Tasa BCV actualizada automáticamente: Bs ' || to_char(round(p_rate, 2), 'FM999G999G990D00'));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._apply_rate(numeric) from public, anon, authenticated;

-- super admin: datos del comercio, incluido el país (al cambiarlo se ajustan moneda, tasa, IVA e IGTF)
create or replace function public.update_company(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text; v_new text := nullif(p->>'country', ''); v_rate numeric;
begin
  if not public.is_super() then raise exception 'No tienes permiso para esta acción'; end if;
  select country into v_old from public.companies where id = p_id;
  if v_old is null then raise exception 'Comercio no encontrado'; end if;
  if v_new is not null and v_new not in ('VE','CL') then raise exception 'País no válido'; end if;
  update public.companies set
    name = coalesce(nullif(trim(p->>'name'),''), name), rif = coalesce(nullif(trim(p->>'rif'),''), rif),
    business_type = coalesce(nullif(trim(p->>'business_type'),''), business_type), plan = coalesce(p->>'plan', plan),
    show_receipt = coalesce((p->>'show_receipt')::boolean, show_receipt)
  where id = p_id;
  if v_new is not null and v_new <> v_old then
    if v_new = 'CL' then
      update public.companies set country = 'CL', rate = 1, rate_at = now(), rate_auto = false, igtf = false, iva = 19 where id = p_id;
    else
      select rate into v_rate from public.bcv_rates order by id desc limit 1;
      update public.companies set country = 'VE', rate_auto = true, iva = 16, rate = coalesce(v_rate, rate), rate_at = now() where id = p_id;
    end if;
    perform public._log(p_id, 'Cambió el país del comercio a ' || case v_new when 'CL' then 'Chile' else 'Venezuela' end);
  end if;
  perform public._log(p_id, 'Editó los datos del comercio');
end $$;

-- en Chile no hay tasa de cambio
do $$
declare f text; d text;
begin
  foreach f in array array['public.set_rate(numeric)', 'public.set_rate_auto(boolean)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('/*pais*/' in d) = 0 then
      d := regexp_replace(d, E'\nbegin\n', E'\nbegin\n  /*pais*/ if (select country from public.companies where id = public.my_company()) = ''CL'' then raise exception ''En Chile no se usa tasa de cambio''; end if;\n');
      if position('/*pais*/' in d) = 0 then raise exception 'No se pudo ajustar %', f; end if;
      execute d;
    end if;
  end loop;

  -- configuración: el IGTF no existe en Chile
  d := pg_get_functiondef('public.update_settings(jsonb)'::regprocedure);
  if position('/*pais*/' in d) = 0 then
    d := replace(d, 'igtf = coalesce((p->>''igtf'')::boolean, igtf)', '/*pais*/ igtf = case when country = ''CL'' then false else coalesce((p->>''igtf'')::boolean, igtf) end');
    if position('/*pais*/' in d) = 0 then raise exception 'No se pudo ajustar update_settings'; end if;
    execute d;
  end if;

  -- ventas en Chile: medios de pago, referencia opcional en transferencias y total redondeado al peso
  d := pg_get_functiondef('public.register_sale(jsonb)'::regprocedure);
  if position('/*pais*/' in d) = 0 then
    d := replace(d, $r$or v_native is null or v_native <= 0 then raise exception 'Pago inválido'; end if;$r$,
                    $r$or v_native is null or v_native <= 0 then raise exception 'Pago inválido'; end if;
    /*pais*/ if co.country = 'CL' and v_m in ('ves','zelle') then raise exception 'Medio de pago no disponible en Chile'; end if;$r$);
    d := replace(d, $r$if v_m in ('pm','zelle') and length($r$, $r$if v_m in ('pm','zelle') and co.country <> 'CL' and length($r$);
    d := replace(d, E'  v_total := v_sub + v_iva;\n', E'  if co.country = ''CL'' then v_iva := round((v_sub + v_iva) / 100.0) * 100 - v_sub; end if;   -- pesos enteros\n  v_total := v_sub + v_iva;\n');
    if position('/*pais*/' in d) = 0 or position('pesos enteros' in d) = 0 or position('co.country <> ''CL'' and length' in d) = 0 then raise exception 'No se pudo ajustar register_sale'; end if;
    execute d;
  end if;
end $$;

-- texto del tope de descuento: "(5%)" en lugar de "(5.%)"
do $$
declare d text;
begin
  d := pg_get_functiondef('public.register_sale(jsonb)'::regprocedure);
  if position('trim(to_char(v_max,''FM990D99''))' in d) > 0 then
    d := replace(d, 'trim(to_char(v_max,''FM990D99''))', 'rtrim(to_char(v_max,''FM990D99''), ''.,'')');
    execute d;
  end if;
end $$;
