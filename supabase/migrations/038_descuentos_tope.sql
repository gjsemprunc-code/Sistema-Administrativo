-- 038 · Fase 2, paso 6: descuentos por monto y tope por rol.
-- · El descuento por monto lo convierte la app en el porcentaje exacto a toda la venta (sale_discount con decimales), así
--   el reparto entre productos, el IVA y el libro de ventas siguen la misma regla de siempre.
-- · Topes por rol en companies.discount_caps: {"empleado":{"pct":N,"amt":centavos|null},"supervisor":{...}}. El administrador
--   no tiene tope; otros roles usan el tope del empleado. Se compara el mayor descuento combinado de un producto con el % y el
--   descuento total de la venta con el monto.
-- · Por encima del tope la venta necesita autorización (usuario y clave de supervisor o administrador); un supervisor solo
--   autoriza hasta su propio tope. Queda en sales.discount_auth y en el registro.

alter table public.companies add column if not exists discount_caps jsonb;
update public.companies set discount_caps = jsonb_build_object('empleado', jsonb_build_object('pct', max_discount, 'amt', null), 'supervisor', jsonb_build_object('pct', 100, 'amt', null))
 where discount_caps is null;
alter table public.companies alter column discount_caps set default '{"empleado":{"pct":5,"amt":null},"supervisor":{"pct":100,"amt":null}}';
alter table public.companies alter column discount_caps set not null;
do $$ begin
  if exists (select 1 from information_schema.column_privileges where table_schema = 'public' and table_name = 'companies' and grantee = 'authenticated' and privilege_type = 'SELECT' and column_name = 'max_discount') then
    execute 'grant select (discount_caps) on public.companies to authenticated'; end if;
end $$;

alter table public.sales add column if not exists discount_auth uuid references public.profiles(id);
create index if not exists sales_discount_auth on public.sales(discount_auth) where discount_auth is not null;
do $$ begin
  if exists (select 1 from information_schema.column_privileges where table_schema = 'public' and table_name = 'sales' and grantee = 'authenticated' and privilege_type = 'SELECT' and column_name = 'discount') then
    execute 'grant select (discount_auth) on public.sales to authenticated'; end if;
end $$;

-- monto en la moneda del comercio (pesos enteros en Chile)
create or replace function public._money(p_company uuid, p_cents bigint) returns text
language sql stable security definer set search_path = '' as $$
  select '$' || case when (select country from public.companies where id = p_company) = 'CL' then to_char(p_cents / 100.0, 'FM999G999G990') else to_char(p_cents / 100.0, 'FM999G999G990D00') end
$$;
revoke all on function public._money(uuid, bigint) from public, anon, authenticated;

create or replace function public._cap_text(p_company uuid, p_cap jsonb) returns text
language sql stable security definer set search_path = '' as $$
  select rtrim(rtrim(to_char(coalesce((p_cap->>'pct')::numeric, 0), 'FM990D99'), '0'), '.,') || '%'
    || case when p_cap->>'amt' is not null then ' y ' || public._money(p_company, (p_cap->>'amt')::bigint) || ' por venta' else '' end
$$;
revoke all on function public._cap_text(uuid, jsonb) from public, anon, authenticated;

-- topes por rol (solo el administrador)
create or replace function public.set_discount_caps(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); v jsonb := '{}'; r text; x jsonb; v_old jsonb;
begin
  if not public.has_role(array['admin']) then raise exception 'Solo el administrador puede cambiar los topes de descuento'; end if;
  foreach r in array array['empleado','supervisor'] loop
    x := coalesce(p->r, '{}');
    if (x->>'pct') is null or (x->>'pct')::numeric < 0 or (x->>'pct')::numeric > 100 then raise exception 'El tope en %% del % debe estar entre 0 y 100', r; end if;
    if nullif(x->>'amt', '') is not null and (x->>'amt')::bigint < 0 then raise exception 'El tope en monto del % no puede ser negativo', r; end if;
    v := v || jsonb_build_object(r, jsonb_build_object('pct', round((x->>'pct')::numeric, 2), 'amt', nullif(x->>'amt', '')::bigint));
  end loop;
  select discount_caps into v_old from public.companies where id = v_c;
  update public.companies set discount_caps = v, max_discount = (v->'empleado'->>'pct')::numeric where id = v_c;
  perform public._log(v_c, 'Cambió los topes de descuento: empleado ' || public._cap_text(v_c, v->'empleado') || ' (antes ' || public._cap_text(v_c, v_old->'empleado')
    || '), supervisor ' || public._cap_text(v_c, v->'supervisor') || ' (antes ' || public._cap_text(v_c, v_old->'supervisor') || ')');
end $$;
revoke all on function public.set_discount_caps(jsonb) from public, anon;
grant execute on function public.set_discount_caps(jsonb) to authenticated;

-- registrar venta: tope por rol con autorización
do $mig$
declare d text;
begin
  d := pg_get_functiondef('public.register_sale(jsonb)'::regprocedure);
  -- variables
  d := replace(d, $r$v_sd numeric := coalesce((p->>'sale_discount')::numeric, 0);$r$,
    $r$v_sd numeric := coalesce((p->>'sale_discount')::numeric, 0); v_dline numeric := 0; v_dauth uuid; v_cap jsonb; v_dover boolean;$r$);
  -- el tope ya no se aplica producto por producto con un máximo fijo: se revisa al final con el tope del rol
  d := replace(d, $r$  v_max := case when public.has_role(array['admin','supervisor']) then 100 else co.max_discount end;$r$, $r$  v_max := 100;$r$);
  d := replace(d, $r$    v_net := round(v_lp * (100 - v_disc) / 100.0 * (100 - v_sd) / 100.0);$r$,
    $r$    v_net := round(v_lp * (100 - v_disc) / 100.0 * (100 - v_sd) / 100.0);
    v_dline := greatest(v_dline, 100 - (100 - v_disc) * (100 - v_sd) / 100);$r$);
  d := replace(d, $r$  -- registro (número consecutivo, existencia, movimientos)$r$,
    $r$  -- descuento sobre el tope del rol: autorización de supervisor (hasta su tope) o administrador
  if v_gross > v_sub and not public.has_role(array['admin']) then
    v_cap := coalesce(co.discount_caps -> public.my_role(), co.discount_caps -> 'empleado', '{"pct":0}');
    v_dover := v_dline > coalesce((v_cap->>'pct')::numeric, 0) + 0.000001 or (v_cap->>'amt' is not null and v_gross - v_sub > (v_cap->>'amt')::bigint);
    if v_dover then
      v_dauth := public._authorizer(v_c, p->>'auth_username', p->>'auth_password');
      if v_dauth is null then
        if nullif(p->>'auth_username', '') is not null then
          perform public._log(v_c, 'Intento fallido de autorizar un descuento sobre el tope');
          raise exception 'Usuario o contraseña de administrador o supervisor incorrectos'; end if;
        raise exception 'El descuento (%, %) supera tu tope (%). Un supervisor o administrador debe autorizar',
          rtrim(rtrim(to_char(v_dline, 'FM990D99'), '0'), '.,') || '%', public._money(v_c, v_gross - v_sub), public._cap_text(v_c, v_cap);
      end if;
      if (select role from public.profiles where id = v_dauth) = 'supervisor' then
        v_cap := coalesce(co.discount_caps -> 'supervisor', '{"pct":100}');
        if v_dline > coalesce((v_cap->>'pct')::numeric, 0) + 0.000001 or (v_cap->>'amt' is not null and v_gross - v_sub > (v_cap->>'amt')::bigint) then
          raise exception 'El descuento supera también el tope del supervisor (%): debe autorizar un administrador', public._cap_text(v_c, v_cap); end if;
      end if;
    end if;
  end if;

  -- registro (número consecutivo, existencia, movimientos)$r$);
  d := replace(d, $r$change_amount, change_currency, rate, client_ref, doc_type)$r$, $r$change_amount, change_currency, rate, client_ref, doc_type, discount_auth)$r$);
  d := replace(d, $r$(p->>'client_ref')::uuid, v_doc)$r$, $r$(p->>'client_ref')::uuid, v_doc, v_dauth)$r$);
  d := replace(d, $r$case when v_gross > v_sub then ' con descuento' else '' end);$r$,
    $r$case when v_gross > v_sub then ' con descuento' else '' end);
  if v_dauth is not null then
    perform public._log(v_c, 'Descuento de ' || rtrim(rtrim(to_char(round((v_gross - v_sub) * 100.0 / v_gross, 2), 'FM990D99'), '0'), '.,') || '% (' || public._money(v_c, v_gross - v_sub)
      || ') sobre el tope en la venta ' || v_num || ', autorizado por ' || (select username from public.profiles where id = v_dauth));
  end if;$r$);
  if (select count(*) from regexp_matches(d, 'v_dline|v_dauth', 'g')) < 12 or d ~ 'co\.max_discount' then raise exception 'register_sale: no se pudo adaptar'; end if;
  execute d;

  -- el "descuento máximo de los vendedores" de la configuración general sigue siendo el tope en % del empleado
  d := pg_get_functiondef('public.update_settings(jsonb)'::regprocedure);
  d := replace(d, $r$max_discount = coalesce((p->>'max_discount')::numeric, max_discount),$r$,
    $r$max_discount = coalesce((p->>'max_discount')::numeric, max_discount), discount_caps = case when p->>'max_discount' is null then discount_caps
      else jsonb_set(discount_caps, '{empleado,pct}', to_jsonb((p->>'max_discount')::numeric)) end,$r$);
  if d !~ 'discount_caps' then raise exception 'update_settings: no se pudo adaptar'; end if;
  execute d;

  d := pg_get_functiondef('public.report_range(timestamptz,timestamptz)'::regprocedure);
  d := replace(d, $r$'discount', s.discount,$r$, $r$'discount', s.discount, 'discount_auth', s.discount_auth,$r$);
  if d !~ 'discount_auth' then raise exception 'report_range: no se pudo adaptar'; end if;
  execute d;
end $mig$;
