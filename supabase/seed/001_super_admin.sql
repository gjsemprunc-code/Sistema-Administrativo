-- Vincula el primer usuario de Auth como super administrador de la plataforma.
-- Idempotente: si ya existe el perfil, no hace nada.
insert into public.profiles (id, company_id, role, name, username, active, must_change_password)
select '6782a52a-3237-41ca-b350-f41bea0cfb5a', null, 'super', 'Super administrador', 'superadmin', true, false
where not exists (select 1 from public.profiles where id = '6782a52a-3237-41ca-b350-f41bea0cfb5a');
insert into public.audit_log (company_id, user_id, action)
select null, '6782a52a-3237-41ca-b350-f41bea0cfb5a', 'Cuenta de super administrador habilitada'
where not exists (select 1 from public.audit_log where action = 'Cuenta de super administrador habilitada');
select p.username, p.role, p.name, p.active, p.company_id is null as plataforma from public.profiles p;
