-- =====================================================================
-- Caja Clara · Migración 006: saldos de clientes con verificación de comercio
-- - customer_balance ahora solo responde para clientes del comercio de quien llama (o super admin).
-- - customer_balances devuelve todos los saldos del comercio en una sola consulta.
-- =====================================================================
begin;

-- versión interna sin verificación (solo la usan otras funciones del servidor)
create or replace function public._customer_balance(p_customer uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(p.usd) from public.payments p join public.sales s on s.id = p.sale_id
                   where s.customer_id = p_customer and p.method = 'credito'), 0)
       - coalesce((select sum(r.usd) from public.receipts r where r.customer_id = p_customer), 0)
$$;
revoke all on function public._customer_balance(uuid) from public, anon, authenticated;

create or replace function public.customer_balance(p_customer uuid) returns bigint
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.customers c where c.id = p_customer and (c.company_id = public.my_company() or public.is_super())) then
    raise exception 'Cliente no encontrado';
  end if;
  return public._customer_balance(p_customer);
end $$;

create or replace function public.customer_balances() returns table(customer_id uuid, balance bigint)
language sql stable security definer set search_path = '' as $$
  select c.id, public._customer_balance(c.id) from public.customers c where c.company_id = public.my_company()
$$;
revoke all on function public.customer_balances() from public, anon;
grant execute on function public.customer_balances() to authenticated;

commit;
