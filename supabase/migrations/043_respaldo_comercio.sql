-- 043 · Respaldo descargable del comercio. Solo el administrador del comercio, solo sus datos.
-- company_backup(desde, hasta) devuelve en un JSON: datos del comercio, productos, existencias por bodega, clientes,
-- proveedores y, del período: ventas (con detalle y pagos), devoluciones (con detalle), compras (con detalle), gastos y
-- documentos fiscales. La aplicación lo convierte en un Excel con una hoja por tabla.
-- Montos en centavos (como en la base). Período de hasta 366 días y hasta 20 000 ventas por descarga.
-- Cada descarga queda en el registro de actividad (no se puede omitir: la registra el servidor).

create or replace function public.company_backup(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid := public.my_company(); v_sales int; r jsonb; v_tz text;
begin
  if c is null or not public.has_role(array['admin']) then raise exception 'Solo el administrador del comercio puede descargar el respaldo'; end if;
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'Período no válido'; end if;
  if p_to - p_from > interval '367 days' then raise exception 'El período del respaldo puede ser de hasta un año'; end if;
  select count(*) into v_sales from public.sales where company_id = c and created_at >= p_from and created_at < p_to;
  if v_sales > 20000 then raise exception 'El período tiene % ventas: elige uno más corto (hasta 20 000 por descarga)', v_sales; end if;

  r := jsonb_build_object(
    'generado', now(), 'desde', p_from, 'hasta', p_to,
    'comercio', (select jsonb_build_object('nombre', name, 'razon_social', legal_name, 'id', rif, 'pais', country, 'giro', giro, 'direccion', address, 'iva', iva, 'tasa', rate)
                 from public.companies where id = c),
    'productos', coalesce((select jsonb_agg(jsonb_build_object('codigo', code, 'barras', barcode, 'nombre', name, 'categoria', category, 'unidad', unit,
                   'costo', cost, 'precios', prices, 'iva', taxable, 'existencia_total', stock, 'minimo', min_stock, 'activo', active) order by name)
                 from public.products where company_id = c), '[]'),
    'existencias', coalesce((select jsonb_agg(jsonb_build_object('codigo', p.code, 'producto', p.name, 'bodega', w.name, 'sucursal', b.name, 'cantidad', s.qty) order by p.name, w.name)
                 from public.product_stock s join public.products p on p.id = s.product_id join public.warehouses w on w.id = s.warehouse_id
                 left join public.branches b on b.id = w.branch_id where s.company_id = c), '[]'),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object('nombre', name, 'id', doc, 'telefono', phone, 'correo', email, 'direccion', address, 'comuna', comuna,
                   'ciudad', city, 'giro', giro, 'lista', price_list, 'limite_credito', credit_limit, 'dias_credito', credit_days) order by name)
                 from public.customers where company_id = c), '[]'),
    'proveedores', coalesce((select jsonb_agg(jsonb_build_object('nombre', name, 'id', rif, 'telefono', phone, 'dias_credito', credit_days) order by name)
                 from public.suppliers where company_id = c), '[]'),
    'ventas', coalesce((select jsonb_agg(jsonb_build_object('numero', s.number, 'fecha', s.created_at, 'documento', s.doc_type, 'estado', s.status,
                   'cliente', k.name, 'cliente_id', k.doc, 'vendedor', u.name, 'sucursal', b.name, 'lista', s.price_list, 'neto', s.subtotal, 'iva', s.iva,
                   'descuento', s.discount, 'igtf', s.igtf, 'total', s.total, 'tasa', s.rate, 'vence', s.due_date, 'sin_conexion_horas', s.delay_hours) order by s.created_at)
                 from public.sales s left join public.customers k on k.id = s.customer_id left join public.profiles u on u.id = s.user_id
                 left join public.branches b on b.id = s.branch_id
                 where s.company_id = c and s.created_at >= p_from and s.created_at < p_to), '[]'),
    'detalle_ventas', coalesce((select jsonb_agg(jsonb_build_object('venta', s.number, 'codigo', p.code, 'producto', i.name, 'cantidad', i.qty, 'precio_neto', i.price,
                   'precio_lista', i.list_price, 'descuento_pct', i.discount_pct, 'costo', i.cost, 'tasa_iva', i.tax_rate) order by s.created_at, i.id)
                 from public.sale_items i join public.sales s on s.id = i.sale_id left join public.products p on p.id = i.product_id
                 where s.company_id = c and s.created_at >= p_from and s.created_at < p_to), '[]'),
    'pagos', coalesce((select jsonb_agg(jsonb_build_object('venta', s.number, 'fecha', s.created_at, 'medio', coalesce(m.name, y.method), 'monto', y.amount_native,
                   'en_dolares', y.usd, 'igtf', y.igtf, 'referencia', y.reference, 'verificado', y.verified) order by s.created_at, y.id)
                 from public.payments y join public.sales s on s.id = y.sale_id left join public.payment_methods m on m.id = y.method_id
                 where s.company_id = c and s.created_at >= p_from and s.created_at < p_to), '[]'),
    'devoluciones', coalesce((select jsonb_agg(jsonb_build_object('numero', n.number, 'fecha', n.created_at, 'venta', s.number, 'cliente', k.name, 'motivo', n.reason,
                   'neto', n.subtotal, 'iva', n.iva, 'total', n.total, 'reintegro', n.refund_method, 'monto_reintegro', n.refund_native, 'vuelve_al_stock', n.restock) order by n.created_at)
                 from public.credit_notes n left join public.sales s on s.id = n.sale_id left join public.customers k on k.id = n.customer_id
                 where n.company_id = c and n.created_at >= p_from and n.created_at < p_to), '[]'),
    'detalle_devoluciones', coalesce((select jsonb_agg(jsonb_build_object('devolucion', n.number, 'producto', i.name, 'cantidad', i.qty, 'precio_neto', i.price, 'tasa_iva', i.tax_rate) order by n.created_at, i.id)
                 from public.credit_note_items i join public.credit_notes n on n.id = i.credit_note_id
                 where n.company_id = c and n.created_at >= p_from and n.created_at < p_to), '[]'),
    'compras', coalesce((select jsonb_agg(jsonb_build_object('numero', o.number, 'fecha', o.created_at, 'proveedor', v.name, 'documento_proveedor', o.supplier_doc,
                   'total', o.total, 'estado', o.status, 'vence', o.due_date, 'pagado', o.paid) order by o.created_at)
                 from public.purchases o left join public.suppliers v on v.id = o.supplier_id
                 where o.company_id = c and o.created_at >= p_from and o.created_at < p_to), '[]'),
    'detalle_compras', coalesce((select jsonb_agg(jsonb_build_object('compra', o.number, 'producto', i.name, 'cantidad', i.qty, 'costo', i.cost) order by o.created_at, i.id)
                 from public.purchase_items i join public.purchases o on o.id = i.purchase_id
                 where o.company_id = c and o.created_at >= p_from and o.created_at < p_to), '[]'),
    'gastos', coalesce((select jsonb_agg(jsonb_build_object('fecha', e.created_at, 'tipo', e.kind, 'categoria', e.category, 'descripcion', e.description,
                   'medio', e.method, 'monto', e.amount_native, 'en_dolares', e.usd) order by e.created_at)
                 from public.expenses e where e.company_id = c and e.created_at >= p_from and e.created_at < p_to), '[]'),
    'documentos_fiscales', coalesce((select jsonb_agg(jsonb_build_object('fecha', f.created_at, 'tipo', f.doc_type, 'estado', f.status, 'folio', f.folio,
                   'numero_control', f.control_number, 'venta', s.number, 'devolucion', n.number, 'emitido', f.issued_at, 'ambiente', f.environment,
                   'proveedor', f.provider, 'motivo', f.reason, 'error', f.error, 'pdf', f.pdf_url) order by f.created_at)
                 from public.fiscal_documents f left join public.sales s on s.id = f.sale_id left join public.credit_notes n on n.id = f.credit_note_id
                 where f.company_id = c and f.created_at >= p_from and f.created_at < p_to), '[]'));

  v_tz := case (select country from public.companies where id = c) when 'CL' then 'America/Santiago' else 'America/Caracas' end;
  perform public._audit(c, 'exportacion', null,
    'Descargó el respaldo del comercio (' || to_char(p_from at time zone v_tz, 'DD/MM/YYYY') || ' al ' || to_char((p_to - interval '1 second') at time zone v_tz, 'DD/MM/YYYY') || ')',
    jsonb_build_object('ventas', v_sales, 'productos', jsonb_array_length(r -> 'productos'), 'clientes', jsonb_array_length(r -> 'clientes')));
  return r;
end $$;
revoke all on function public.company_backup(timestamptz, timestamptz) from public, anon;
grant execute on function public.company_backup(timestamptz, timestamptz) to authenticated;
