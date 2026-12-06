-- 024 · Venezuela: porcentaje del IGTF configurable por comercio (por defecto 3 %), por si la ley cambia la alícuota.
alter table public.companies add column if not exists igtf_rate numeric(5,2) not null default 3;
alter table public.companies drop constraint if exists companies_igtf_rate_check;
alter table public.companies add constraint companies_igtf_rate_check check (igtf_rate >= 0 and igtf_rate <= 10);

do $$
declare d text;
begin
  -- la venta usa el porcentaje del comercio
  d := pg_get_functiondef('public.register_sale(jsonb)'::regprocedure);
  if position('igtf_rate' in d) = 0 then
    d := replace(d, 'v_applied := greatest(0, least(v_rem, round(v_usd / 1.03))); v_igtf := round(v_applied * 0.03);',
                    'v_applied := greatest(0, least(v_rem, round(v_usd / (1 + co.igtf_rate / 100.0)))); v_igtf := round(v_applied * co.igtf_rate / 100.0);');
    if position('igtf_rate' in d) = 0 then raise exception 'No se pudo ajustar register_sale'; end if;
    execute d;
  end if;
  -- el administrador lo cambia en Configuración
  d := pg_get_functiondef('public.update_settings(jsonb)'::regprocedure);
  if position('igtf_rate' in d) = 0 then
    d := replace(d, 'max_discount = coalesce((p->>''max_discount'')::numeric, max_discount),',
                    'max_discount = coalesce((p->>''max_discount'')::numeric, max_discount), igtf_rate = coalesce((p->>''igtf_rate'')::numeric, igtf_rate),');
    if position('igtf_rate' in d) = 0 then raise exception 'No se pudo ajustar update_settings'; end if;
    execute d;
  end if;
end $$;
