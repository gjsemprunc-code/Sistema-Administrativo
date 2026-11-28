-- 012 · Bloqueo en el servidor de Gastos según el menú habilitado.
-- Los retiros y gastos que cada persona registra desde su turno de caja siguen permitidos
-- (la caja los necesita para cuadrar) y cada uno sigue viendo los suyos (política expenses_read_own).

drop policy if exists expenses_read on public.expenses;
create policy expenses_read on public.expenses for select to authenticated
  using ((company_id = public.my_company() and public.is_admin() and public.has_menu('gastos')) or public.is_super());

-- registrar un gasto fuera del turno (sección Gastos) exige Gastos habilitado
do $$
declare d text;
begin
  d := pg_get_functiondef('public.register_expense(jsonb)'::regprocedure);
  if position('has_menu(''gastos'')' in d) = 0 then
    d := replace(d, '  select * into co from public.companies where id = v_c;',
      '  if not coalesce((p->>''from_shift'')::boolean, not public.is_admin()) and not public.has_menu(''gastos'') then raise exception ''No tienes permiso para esta acción''; end if;' || chr(10) ||
      '  select * into co from public.companies where id = v_c;');
    if position('has_menu(''gastos'')' in d) = 0 then raise exception 'No se pudo proteger register_expense'; end if;
    execute d;
  end if;
end $$;

-- reportes: los gastos del comercio solo con Gastos habilitado
do $$
declare d text;
begin
  d := pg_get_functiondef('public.report_range(timestamptz, timestamptz)'::regprocedure);
  if position('expenses_blocked' in d) = 0 then
    d := replace(d, '''expenses'', coalesce((select jsonb_agg(',
      '''expenses_blocked'', not public.has_menu(''gastos''),' || chr(10) || '    ''expenses'', case when not public.has_menu(''gastos'') then ''[]''::jsonb else coalesce((select jsonb_agg(');
    d := replace(d, 'from public.expenses e where e.company_id = c and e.created_at >= p_from and e.created_at < p_to), ''[]''),',
      'from public.expenses e where e.company_id = c and e.created_at >= p_from and e.created_at < p_to), ''[]'') end,');
    if position('expenses_blocked' in d) = 0 or position('''[]'') end,' in d) = 0 then raise exception 'No se pudo proteger report_range'; end if;
    execute d;
  end if;
end $$;
