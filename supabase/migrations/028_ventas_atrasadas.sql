-- 028 · Ventas que llegan con atraso (Fase 1, paso 3)
-- Una venta hecha sin internet guarda la hora en que se hizo (created_at) y se registra en el servidor al volver la
-- conexión. received_at guarda cuándo llegó y delay_hours la diferencia, para avisar al administrador cuando un equipo
-- pasó mucho tiempo sin enviar ventas (sus documentos fiscales se emiten con ese atraso).
-- Las ventas anteriores a esta migración quedan con received_at = created_at (sin atraso conocido).

alter table public.sales add column if not exists received_at timestamptz;
update public.sales set received_at = created_at where received_at is null;
alter table public.sales alter column received_at set default now(), alter column received_at set not null;
alter table public.sales add column if not exists delay_hours numeric(8,2)
  generated always as (round((extract(epoch from (received_at - created_at)) / 3600)::numeric, 2)) stored;
create index if not exists sales_late_idx on public.sales (company_id, received_at) where delay_hours >= 12;
