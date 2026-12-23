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
Publicado en **https://sistema.servtecgs.cl** (Vercel). Base de datos en Supabase con 43 migraciones.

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
- [x] 042: base para proveedores fiscales reales: cuenta fiscal por comercio (proveedor, ambiente de certificación o producción) que configura solo el super admin, clave cifrada en Supabase Vault (solo se muestran sus 4 últimos caracteres), envío en dos tiempos con pg_net y clave de idempotencia (un reintento nunca emite dos veces), PDF oficial en el comprobante y proveedor falso para pruebas. Faltan los adaptadores de cada país (requieren elegir proveedor).
- [x] Ventas sin conexión en IndexedDB: una venta por registro (dos pestañas no se pisan), el navegador no las borra (almacenamiento persistente), si el equipo no puede guardar la venta lo avisa y no la da por registrada, y las colas antiguas de localStorage se migran solas. La copia del catálogo de Vender también pasa a IndexedDB.
- [x] 043: respaldo descargable del comercio (Configuración → «Respaldo de tus datos», solo administradores): un Excel con productos, existencias, clientes, proveedores y las ventas, pagos, devoluciones, compras, gastos y documentos fiscales del período (hasta un año y 20 000 ventas). Cada descarga queda en el registro de actividad.

**Venezuela y Chile**
- [x] 014: tasa BCV automática cada 30 minutos (solo Venezuela).
- [x] 024: porcentaje del IGTF configurable (por defecto 3 %).
- [x] 020: país del comercio. Chile: pesos sin decimales, IVA 19 % con precios con IVA incluido, sin IGTF, RUT, medios de pago y billetes chilenos.

**Documentos fiscales (base, a la espera del proveedor)**
- [x] 021: datos fiscales del comercio y del cliente, boleta o factura al cobrar, registro de documentos con estados y simulador del proveedor.
- [x] 022: contingencia (reintentos con espera creciente, simulación de caída), timbre o QR en el documento, envío por correo y WhatsApp, reporte de documentos fiscales.
- [ ] Conector real: imprenta digital autorizada (Venezuela) y proveedor de boleta electrónica del SII (Chile).

**Pruebas**: `supabase/tests/` tiene 36 baterías (seguridad, cálculos, permisos, menús, bloqueo, dos pasos, Chile, documentos fiscales, contingencia, ventas por vendedor, IGTF, eliminación de productos, menús por rol, monitoreo de errores, proveedor fiscal y respaldo). Informes de revisión: `docs/INFORME-REVISION-2026-11.md` y `docs/INFORME-REVISION-2026-12.md`. Respaldos y cómo recuperar el sistema: `docs/RECUPERACION.md`.

## Pruebas de extremo a extremo de la aplicación
**Automático (en cada cambio):** el trabajo «Recorridos de pantalla» del mismo flujo levanta un Supabase temporal, carga
`scripts/semilla_pantallas.py` (un comercio de Venezuela y uno de Chile, solo en esa base) y corre con Playwright los
recorridos de `app/e2e/*.spec.ts`: inicio de sesión y menús por rol, venta en Venezuela (factura, la ventana de cobro se
cierra, baja el stock), venta en Chile (boleta), descuento sobre el tope con clave del supervisor, devolución con nota de
crédito, cambiar a factura (Venezuela y Chile), venta sin internet sin duplicados (también al recargar la página, con dos pestañas, con el almacenamiento lleno y con una cola de 200 ventas), cierre de turno con diferencia, compra,
reportes que cuadran con la base, respaldo descargable que cuadra con la base y emisión con un proveedor fiscal falso (`scripts/proveedor_prueba.py`, caído y de vuelta). Cada recorrido falla si la página tiene un error de JavaScript, y al final se exige
que el monitoreo no haya registrado errores. Si algo falla, las capturas quedan como artefacto del flujo.

**En tu equipo:** con el Supabase local levantado y la semilla cargada, compila con `VITE_SUPABASE_URL=http://127.0.0.1:54321`
y la clave anónima local, corre `npx vite preview --port 4173` y luego `npm run e2e` en `app/`. La vista previa agrega la
dirección local a la política de seguridad (CSP) solo cuando la aplicación apunta a un Supabase local.

**Prueba de humo en producción:** `.github/workflows/humo.yml` corre cuando Vercel termina de publicar un commit de
`main`, una vez al día y a mano. Solo lee: revisa las cabeceras de seguridad, que el sitio sirva la versión recién
publicada y que la página de inicio cargue sin errores (con un usuario inexistente, el servidor debe contestar
«incorrectos»). Si falla, la corrida queda en rojo en Actions; las corridas diarias fallidas además llegan por correo de
GitHub a la cuenta que hizo el último cambio del horario.

Los scripts antiguos `app/e2e/*.cjs` (Fase 1: `admin-inicio`, `pos`, `ventas-caja`, `inventario-compras-clientes`,
`admin-gestion`, `sin-conexion`, `sin-conexion-rechazo`) se corren a mano y no forman parte del flujo automático. Los dos
de sin conexión leen la cola antigua de localStorage: desde la versión con IndexedDB los reemplazan `07` y `07b`.

## Cómo probar la base de datos
**Automático (en cada cambio):** el flujo `.github/workflows/pruebas.yml` compila la aplicación y corre las 36 baterías en
una base Supabase temporal con las 43 migraciones. Nunca toca producción ni usa claves. Cada resultado se compara con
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
