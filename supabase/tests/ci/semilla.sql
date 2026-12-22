-- Semilla SOLO para la base temporal de las pruebas automáticas (CI). Nunca se ejecuta en producción.
-- Crea un super administrador de prueba porque funciones_test.sql usa el super existente para crear un comercio.
insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'super.ci@test.local') on conflict do nothing;
insert into public.profiles (id, company_id, role, name, username)
values ('00000000-0000-4000-8000-000000000001', null, 'super', 'Super CI', 'super.ci') on conflict do nothing;
