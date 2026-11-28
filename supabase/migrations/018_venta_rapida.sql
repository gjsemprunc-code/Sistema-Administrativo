-- 018 · Modo venta rápida: el comercio decide si se abre el comprobante después de cada venta.
alter table public.companies add column if not exists show_receipt boolean not null default true;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.update_settings(jsonb)'::regprocedure);
  if position('show_receipt' in d) = 0 then
    d := replace(d, 'receipt_footer = coalesce(p->>''receipt_footer'', receipt_footer)',
                    'receipt_footer = coalesce(p->>''receipt_footer'', receipt_footer),' || chr(10) || '    show_receipt = coalesce((p->>''show_receipt'')::boolean, show_receipt)');
    if position('show_receipt' in d) = 0 then raise exception 'No se pudo actualizar update_settings'; end if;
    execute d;
  end if;
end $$;
