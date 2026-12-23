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
Publicado en **https://sistema.servtecgs.cl** (Vercel). Base de datos en Supabase con 41 migraciones.

**Base del sistema**
- [x] 001–004: estructura, seguridad por comercio, plataforma, caja y ventas (todo el dinero se calcula en el servidor), devoluciones, abonos, compras, gastos, inventario y conciliación.
- [x] 005–006: permisos del vendedor y saldos de clientes.
- [x] Aplicación React + TypeScript: punto de venta, ventas, caja y turnos, inventario, compras, clientes, gastos, configuración, usuarios y 12 reportes.
- [x] Funcionamiento sin internet (PWA) con sincronización sin duplicados; aviso de versión nueva.

**Administración de la plataforma**
- [x] 007: logo de cada comercio. 015: foto opcional de productos.
- [x] 008: editar y eliminar usuarios (solo sin movimientos).
- [x] 009–010: menú habilitado por comercio y por usuario.
- [x] 011–013: bloqueo en el servidor de las 11 secciones según el menú.
- [x] 016: endurecimiento y cabeceras de seguridad (CSP, anti-clickjacking).
- [x] 017: verificación en dos pasos (obligatoria para el super admin).
- [x] 018–019: modo venta rápida (sin abrir el comprobante).
- [x] 023: revisión de seguridad: cada vendedor lee solo sus ventas (y las de clientes con Clientes), políticas más rápidas e índices.
- [x] 041: monitoreo de errores sin servicios externos: los errores de pantalla quedan registrados (sin correos ni números), una pantalla con error muestra «Algo falló — Volver a cargar» y el super admin ve la «Salud del sistema» (errores, documentos fiscales atrasados o rechazados, tareas programadas con fallas).

**Venezuela y Chile**
- [x] 014: tasa BCV automática cada 30 minutos (solo Venezuela).
- [x] 024: porcentaje del IGTF configurable (por defecto 3 %).
- [x] 020: país del comercio. Chile: pesos sin decimales, IVA 19 % con precios con IVA incluido, sin IGTF, RUT, medios de pago y billetes chilenos.

**Documentos fiscales (base, a la espera del proveedor)**
- [x] 021: datos fiscales del comercio y del cliente, boleta o factura al cobrar, registro de documentos con estados y simulador del proveedor.
- [x] 022: contingencia (reintentos con espera creciente, simulación de caída), timbre o QR en el documento, envío por correo y WhatsApp, reporte de documentos fiscales.
- [ ] Conector real: imprenta digital autorizada (Venezuela) y proveedor de boleta electrónica del SII (Chile).

**Pruebas**: `supabase/tests/` tiene 33 baterías (seguridad, cálculos, permisos, menús, bloqueo, dos pasos, Chile, documentos fiscales, contingencia, ventas por vendedor, IGTF, eliminación de productos, menús por rol y monitoreo de errores). Informes de revisión: `docs/INFORME-REVISION-2026-11.md` y `docs/INFORME-REVISION-2026-12.md`.

## Pruebas de extremo a extremo de la aplicación
`app/e2e/`: `admin-inicio`, `pos` (28), `ventas-caja` (23), `inventario-compras-clientes` (30), `admin-gestion` (39), `sin-conexion` (17) y `sin-conexion-rechazo` (4). Corren contra Supabase con el servidor de vista previa (`npm run build && npm run preview`).

## Cómo probar la base de datos
**Automático (en cada cambio):** el flujo `.github/workflows/pruebas.yml` compila la aplicación y corre las 33 baterías en
una base Supabase temporal con las 41 migraciones. Nunca toca producción ni usa claves. Cada resultado se compara con
`supabase/tests/esperado/`; si una comprobación cambia, la prueba falla y muestra la línea exacta.
Después corre `scripts/concurrencia.py`: dos sesiones reales venden la última unidad a la vez y solo una debe pasar (caso QA-005).

**En tu equipo (necesita Docker y la CLI de Supabase):**
```bash
supabase init --force && supabase db start
PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -f supabase/tests/ci/semilla.sql
python3 scripts/pruebas_bd.py                # compara con lo esperado
python3 scripts/pruebas_bd.py --actualizar   # solo si el cambio de resultado es intencional; revisar el diff antes de subirlo
```

**Contra la base real (solo lectura en la práctica: cada batería se deshace sola):**
```bash
python3 scripts/sql.py supabase/tests/rls_test.sql
```

## Seguridad
Ninguna clave se guarda en este repositorio. Las claves de Supabase se configuran como variables de entorno o secretos.
Publicado en Vercel.
