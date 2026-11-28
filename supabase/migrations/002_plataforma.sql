-- =====================================================================
-- Caja Clara · Migración 002: plataforma (comercios, usuarios, configuración)
-- Todas las funciones validan el rol y el comercio de quien llama.
-- Los usuarios de comercio entran con su nombre de usuario; internamente su correo
-- es <usuario>@usuarios.cajaclara.invalid (dominio reservado que nunca recibe correo).
-- =====================================================================
begin;

-- ---------- utilidades internas ----------
create or replace function public._log(p_company uuid, p_action text) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log(company_id, user_id, action) values (p_company, auth.uid(), left(p_action, 500));
$$;

create or replace function public._gen_password() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare a text := 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea := extensions.gen_random_bytes(10); s text := ''; i int;
begin
  for i in 0..9 loop s := s || substr(a, (get_byte(b, i) % length(a)) + 1, 1); end loop;
  -- garantiza minúscula, mayúscula y número (requisito de Auth)
  if s !~ '[a-z]' then s := 'k' || substr(s, 2); end if;
  if s !~ '[A-Z]' then s := substr(s, 1, 1) || 'M' || substr(s, 3); end if;
  if s !~ '[0-9]' then s := substr(s, 1, 9) || '7'; end if;
  return s;
end $$;

create or replace function public._user_email(p_username text) returns text
language sql immutable set search_path = '' as $$ select p_username || '@usuarios.cajaclara.invalid' $$;

-- Crea el usuario de Auth (confirmado) y su perfil. Devuelve la contraseña generada.
create or replace function public._create_auth_user(p_company uuid, p_role text, p_name text, p_username text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_pass text := public._gen_password(); v_email text;
begin
  p_username := lower(trim(p_username));
  if p_username !~ '^[a-z0-9._-]{3,40}$' then raise exception 'Usuario inválido: usa de 3 a 40 letras, números, punto, guion o guion bajo'; end if;
  if exists (select 1 from public.profiles where username = p_username) then raise exception 'El usuario % ya existe', p_username; end if;
  if length(trim(coalesce(p_name,''))) < 2 then raise exception 'Escribe el nombre de la persona'; end if;
  v_email := public._user_email(p_username);
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(v_pass, extensions.gen_salt('bf')), now(),
    jsonb_build_object('provider','email','providers',jsonb_build_array('email')), '{}'::jsonb, now(), now(), '', '', '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());
  insert into public.profiles (id, company_id, role, name, username, active, must_change_password)
  values (v_id, p_company, p_role, trim(p_name), p_username, true, true);
  return v_pass;
end $$;

-- ¿Puede quien llama administrar a este usuario?
create or replace function public._can_manage(p_target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles t where t.id = p_target and t.role <> 'super' and t.id <> auth.uid()
    and (public.is_super() or (public.is_admin() and t.role = 'empleado' and t.company_id = public.my_company())))
$$;

-- ---------- super admin: comercios ----------
create or replace function public.create_company(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_pass text; v_user text := lower(trim(p->>'admin_username')); v_prefix text;
begin
  if not public.is_super() then raise exception 'No tienes permiso para esta acción'; end if;
  v_prefix := left(regexp_replace(upper(coalesce(p->>'prefix','')), '[^A-Z0-9]', '', 'g'), 4);
  if v_prefix = '' then v_prefix := 'DOC'; end if;
  insert into public.companies (name, business_type, rif, phone, plan, prefix, rate)
  values (trim(p->>'name'), coalesce(nullif(trim(p->>'business_type'),''),'Comercio'), coalesce(nullif(trim(p->>'rif'),''),'—'),
          nullif(trim(p->>'phone'),''), coalesce(p->>'plan','prueba'), v_prefix,
          coalesce((select max(rate) from public.companies), 0))
  returning id into v_id;
  v_pass := public._create_auth_user(v_id, 'admin', p->>'admin_name', v_user);
  perform public._log(v_id, 'Creó el comercio y el usuario administrador ' || v_user);
  return jsonb_build_object('company_id', v_id, 'username', v_user, 'password', v_pass);
end $$;

create or replace function public.update_company(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super() then raise exception 'No tienes permiso para esta acción'; end if;
  update public.companies set
    name = coalesce(nullif(trim(p->>'name'),''), name), rif = coalesce(nullif(trim(p->>'rif'),''), rif),
    business_type = coalesce(nullif(trim(p->>'business_type'),''), business_type), plan = coalesce(p->>'plan', plan)
  where id = p_id;
  if not found then raise exception 'Comercio no encontrado'; end if;
  perform public._log(p_id, 'Editó los datos del comercio');
end $$;

create or replace function public.set_company_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super() then raise exception 'No tienes permiso para esta acción'; end if;
  update public.companies set status = p_status where id = p_id;
  if not found then raise exception 'Comercio no encontrado'; end if;
  perform public._log(p_id, case when p_status = 'activo' then 'Reactivó el acceso del comercio' else 'Suspendió el acceso del comercio' end);
end $$;

-- ---------- usuarios ----------
create or replace function public.create_user(p_company uuid, p_name text, p_username text, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_pass text;
begin
  if p_role not in ('admin','empleado') then raise exception 'Rol inválido'; end if;
  if not (public.is_super() or (public.is_admin() and p_role = 'empleado' and p_company = public.my_company())) then
    raise exception 'No tienes permiso para esta acción'; end if;
  if not exists (select 1 from public.companies where id = p_company) then raise exception 'Comercio no encontrado'; end if;
  v_pass := public._create_auth_user(p_company, p_role, p_name, p_username);
  perform public._log(p_company, 'Creó el usuario ' || lower(trim(p_username)) || ' (' || p_role || ')');
  return jsonb_build_object('username', lower(trim(p_username)), 'password', v_pass);
end $$;

create or replace function public.reset_password(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_pass text := public._gen_password(); v_prof public.profiles;
begin
  if not public._can_manage(p_user) then raise exception 'No tienes permiso para esta acción'; end if;
  select * into v_prof from public.profiles where id = p_user;
  update auth.users set encrypted_password = extensions.crypt(v_pass, extensions.gen_salt('bf')), updated_at = now() where id = p_user;
  update public.profiles set must_change_password = true where id = p_user;
  delete from auth.sessions where user_id = p_user;          -- cierra sus sesiones abiertas
  perform public._log(v_prof.company_id, 'Generó nueva contraseña para ' || v_prof.username);
  return jsonb_build_object('username', v_prof.username, 'password', v_pass);
end $$;

create or replace function public.set_user_active(p_user uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_prof public.profiles;
begin
  if not public._can_manage(p_user) then raise exception 'No tienes permiso para esta acción'; end if;
  update public.profiles set active = p_active where id = p_user returning * into v_prof;
  if not p_active then delete from auth.sessions where user_id = p_user; end if;
  perform public._log(v_prof.company_id, (case when p_active then 'Activó' else 'Desactivó' end) || ' el usuario ' || v_prof.username);
end $$;

-- Lo llama la aplicación después de que el usuario cambia su contraseña con Auth.
create or replace function public.password_changed() returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set must_change_password = false where id = auth.uid();
  perform public._log(public.my_company(), 'Cambió su contraseña');
end $$;

-- Datos de sesión para la aplicación: perfil + comercio en una sola llamada.
create or replace function public.whoami() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'username', p.username, 'role', p.role,
    'must_change_password', p.must_change_password, 'company', to_jsonb(c) - 'logo_path')
  from public.profiles p left join public.companies c on c.id = p.company_id
  where p.id = auth.uid() and p.active and (p.role = 'super' or c.status = 'activo')
$$;

-- ---------- configuración del comercio (administrador) ----------
create or replace function public.update_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); v_prefix text;
begin
  if not public.is_admin() then raise exception 'No tienes permiso para esta acción'; end if;
  v_prefix := nullif(left(regexp_replace(upper(coalesce(p->>'prefix','')), '[^A-Z0-9]', '', 'g'), 4), '');
  update public.companies set
    name = coalesce(nullif(trim(p->>'name'),''), name), rif = coalesce(nullif(trim(p->>'rif'),''), rif),
    phone = coalesce(p->>'phone', phone), address = coalesce(p->>'address', address),
    prefix = coalesce(v_prefix, prefix),
    iva = coalesce((p->>'iva')::numeric, iva), taxpayer = coalesce(p->>'taxpayer', taxpayer),
    igtf = coalesce((p->>'igtf')::boolean, igtf), max_discount = coalesce((p->>'max_discount')::numeric, max_discount),
    receipt_footer = coalesce(p->>'receipt_footer', receipt_footer)
  where id = v_c;
  perform public._log(v_c, 'Actualizó la configuración del comercio');
end $$;

create or replace function public.set_rate(p_rate numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company();
begin
  if not public.is_admin() then raise exception 'No tienes permiso para esta acción'; end if;
  if p_rate is null or p_rate <= 0 then raise exception 'Escribe una tasa válida'; end if;
  update public.companies set rate = round(p_rate, 4), rate_at = now() where id = v_c;
  perform public._log(v_c, 'Cambió la tasa a Bs ' || to_char(round(p_rate,2), 'FM999G999G990D00'));
end $$;

create or replace function public.add_price_list(p_name text, p_discount numeric) returns text
language plpgsql security definer set search_path = '' as $$
declare v_c uuid := public.my_company(); v_key text; v_name text := regexp_replace(trim(p_name), '\s+', ' ', 'g');
begin
  if not public.is_admin() then raise exception 'No tienes permiso para esta acción'; end if;
  if v_name !~ '^[[:alnum:] áéíóúÁÉÍÓÚñÑüÜ]{2,20}$' then raise exception 'Usa solo letras, números y espacios (2 a 20 caracteres)'; end if;
  if p_discount < 0 or p_discount >= 100 then raise exception 'El descuento debe estar entre 0 y 99%%'; end if;
  v_key := trim(both '-' from regexp_replace(lower(translate(v_name, 'áéíóúÁÉÍÓÚñÑüÜ', 'aeiouAEIOUnNuU')), '[^a-z0-9]+', '-', 'g'));
  if exists (select 1 from public.companies c, jsonb_array_elements(c.price_lists) l where c.id = v_c and l->>'key' = v_key) then
    raise exception 'Esa lista ya existe'; end if;
  update public.companies set price_lists = price_lists || jsonb_build_array(jsonb_build_object('key', v_key, 'name', v_name)) where id = v_c;
  update public.products set prices = prices || jsonb_build_object(v_key, round(coalesce((prices->>'detal')::bigint, 0) * (100 - p_discount) / 100))
  where company_id = v_c;
  perform public._log(v_c, 'Creó la lista de precios ' || v_name);
  return v_key;
end $$;

-- ---------- permisos de ejecución ----------
revoke all on function public._log(uuid,text), public._gen_password(), public._user_email(text),
  public._create_auth_user(uuid,text,text,text), public._can_manage(uuid) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['create_company(jsonb)','update_company(uuid,jsonb)','set_company_status(uuid,text)',
    'create_user(uuid,text,text,text)','reset_password(uuid)','set_user_active(uuid,boolean)','password_changed()','whoami()',
    'update_settings(jsonb)','set_rate(numeric)','add_price_list(text,numeric)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop; end $$;

commit;
