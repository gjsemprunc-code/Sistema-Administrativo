-- 016 · Endurecimiento: las funciones de internet de pg_net (usadas solo por la tasa BCV programada)
-- y su cola de respuestas no deben estar al alcance de los usuarios de la aplicación.
revoke usage on schema net from anon, authenticated;
revoke all on all functions in schema net from public, anon, authenticated;
revoke all on all tables in schema net from public, anon, authenticated;
alter default privileges in schema net revoke all on functions from public, anon, authenticated;
alter default privileges in schema net revoke all on tables from public, anon, authenticated;
