# Caja Clara · Sistema Administrativo

Sistema administrativo y de ventas multi-comercio para Venezuela (dólares y bolívares, IGTF, turnos de caja, notas de crédito).
Desarrollado por Services Technology · ServTec GS.

## Estructura
- `supabase/migrations/` — estructura de la base de datos (PostgreSQL en Supabase) con seguridad por comercio (RLS).
- `supabase/tests/` — pruebas de seguridad de la base de datos.
- `scripts/sql.py` — ejecuta archivos SQL en el proyecto mediante la API de administración de Supabase.
- `demo/` — demo funcional en un solo archivo HTML (`demo/caja-clara.html`), su código fuente (`demo/src`) y las pruebas automáticas (`demo/pruebas`).

## Estado
- [x] Migración 001: estructura, roles y seguridad por comercio (21 comprobaciones de seguridad aprobadas).
- [ ] Migración 002: funciones del servidor (ventas, notas de crédito, compras, turnos).
- [ ] Aplicación web instalable (PWA) con funcionamiento sin internet.
- [ ] Integración con imprenta digital autorizada (SENIAT).

## Seguridad
Ninguna clave se guarda en este repositorio. Las claves de Supabase se configuran como variables de entorno o secretos.
