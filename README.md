# Caja Clara · Sistema Administrativo

Sistema administrativo y de ventas multi-comercio para Venezuela (dólares y bolívares, IGTF, turnos de caja, notas de crédito).
Desarrollado por Services Technology · ServTec GS.

## Estructura
- `supabase/migrations/` — estructura de la base de datos (PostgreSQL en Supabase) con seguridad por comercio (RLS).
- `supabase/seed/` — super admin y catálogo del comercio de demostración.
- `supabase/tests/` — pruebas de seguridad de la base de datos.
- `scripts/sql.py` — ejecuta archivos SQL en el proyecto mediante la API de administración de Supabase.
- `app/` — aplicación web (React + TypeScript + Vite). `cd app && npm install && npm run dev`.
- `demo/` — demo funcional en un solo archivo HTML (`demo/caja-clara.html`), su código fuente (`demo/src`) y las pruebas automáticas (`demo/pruebas`).

## Estado
- [x] Migración 001: estructura, roles y seguridad por comercio (21 comprobaciones de seguridad aprobadas).
- [x] Migración 002: plataforma (comercios, usuarios, contraseñas, configuración, listas de precios).
- [x] Migración 003: turnos de caja y registro de ventas (precios, descuentos, IVA, IGTF, crédito y vuelto calculados en el servidor).
- [x] Migración 004: devoluciones con autorización, abonos, compras, gastos, ajustes de inventario y conciliación.
- [x] Pruebas: `supabase/tests/rls_test.sql` (seguridad por comercio) y `supabase/tests/funciones_test.sql` (cálculos y permisos).
- [x] Aplicación (React + TypeScript): inicio de sesión real, cambio obligatorio de contraseña, panel del super admin, tasa del día. Prueba de extremo a extremo: 16/16.
- [x] Aplicación: punto de venta (escáner, cantidades, descuentos con tope, cliente por cédula, ventas en espera, pagos mixtos con IGTF, límite de crédito, comprobante en Bs, ticket 80 mm, WhatsApp). Prueba de extremo a extremo: 28/28.
- [x] Aplicación: ventas (filtros por fecha, vendedor y método; devoluciones con autorización del administrador) y caja y turnos (conteo de billetes, retiros y gastos, cierre forzado, conciliación). Prueba de extremo a extremo: 23/23.
- [x] Aplicación: inventario (productos, código de barras, ajustes, movimientos, importación desde Excel), compras y proveedores, clientes (abonos, límite de crédito, historial, WhatsApp). Prueba de extremo a extremo: 30/30.
- [x] Aplicación: inicio con alertas e indicadores, gastos, configuración (IVA, IGTF, tope de descuento, mensaje al pie), listas de precios con ajuste masivo, usuarios del comercio y 12 reportes con descarga a Excel. Prueba de extremo a extremo: 39/39.
- [ ] Logo del comercio en el comprobante (requiere almacenamiento de archivos).
- [x] Funcionamiento sin internet (PWA): instalable, abre sin conexión, vende con comprobante provisional, sincroniza al volver internet sin duplicar, y separa las ventas rechazadas. Pruebas: 17/17 + 4/4.
- [ ] Publicación (Vercel).
- [ ] Integración con imprenta digital autorizada (SENIAT).

## Pruebas de extremo a extremo de la aplicación
`app/e2e/`: `admin-inicio`, `pos` (28), `ventas-caja` (23), `inventario-compras-clientes` (30), `admin-gestion` (39), `sin-conexion` (17) y `sin-conexion-rechazo` (4). Corren contra Supabase con el servidor de vista previa (`npm run build && npm run preview`).

## Cómo probar la base de datos
```bash
python3 scripts/sql.py supabase/tests/rls_test.sql
python3 scripts/sql.py supabase/tests/funciones_test.sql
```
Ambas terminan con un error intencional que contiene los resultados y deshace todos los cambios.

## Seguridad
Ninguna clave se guarda en este repositorio. Las claves de Supabase se configuran como variables de entorno o secretos.
Publicado en Vercel.
