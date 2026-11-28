-- 017 · Verificación en dos pasos (código TOTP de Supabase Auth).
-- · Quien activó la verificación y entró solo con contraseña (sesión "aal1") no ve ni toca datos
--   hasta poner el código (sesión "aal2").
-- · Los poderes de super administrador exigen SIEMPRE la sesión con código (la app obliga a configurarla).

-- ¿La sesión actual cumple el nivel exigido? (con código, o el usuario no tiene verificación activa)
create or replace function public._aal_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;
revoke all on function public._aal_ok() from public, anon;
grant execute on function public._aal_ok() to authenticated;

create or replace function public.my_company() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.company_id from public.profiles p
  join public.companies c on c.id = p.company_id
  where p.id = auth.uid() and p.active and c.status = 'activo' and public._aal_ok()
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.active and public._aal_ok()
$$;

create or replace function public.is_super() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.role = 'super' from public.profiles p where p.id = auth.uid() and p.active), false)
     and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;

-- has_menu: el super solo cuenta como tal con sesión verificada
create or replace function public.has_menu(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (p.role = 'super' and public.is_super()) or (p.role <> 'super' and public._aal_ok() and
      (c.menus is null or c.menus -> p.role is null or (c.menus -> p.role) ? p_id)
      and (p.menus is null or p.menus ? p_id))
    from public.profiles p left join public.companies c on c.id = p.company_id
    where p.id = auth.uid() and p.active), false)
$$;
