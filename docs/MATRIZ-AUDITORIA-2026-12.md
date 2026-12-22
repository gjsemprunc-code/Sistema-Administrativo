# Matriz de auditoría del sistema Administrativo frente al diseño VENDEPRO CORE — diciembre 2026

Entregable previo pedido en la sección 17 del documento *VENDEPRO CORE · Especificación funcional y técnica v1.0*.
Se revisó el código del repositorio (26 migraciones, 18 baterías de pruebas, 24 pantallas y librerías) sin modificar nada.

**Decisiones tomadas por la dueña del producto (22-12-2026)**

- El producto sigue llamándose **Administrativo**. No se adopta el nombre VENDEPRO.
- Se mantienen **Venezuela y Chile** como hoy, en un solo sistema.
- Rubro piloto: **abastos, bodegas y minimarkets**. Segunda opción: ferreterías.
- Facturación en Venezuela: conectar el sistema a una **imprenta digital autorizada** según la Providencia SNAT/2026/00093
  (G.O. 43.484, 21-10-2026). Según las fuentes consultadas, entra en vigencia el **19-04-2027**. Antes de construir hay que
  validar con un asesor local la imprenta que se usará y el manual técnico, que aún no está publicado.
- Modo sin conexión: se mantiene como está, con avisos cuando haya ventas sin enviar por 12 y 24 horas.
- Tecnología: se **mantiene la actual** (React + Supabase/PostgreSQL con RLS y funciones transaccionales). No se reescribe
  en NestJS/Redis; el propio documento dice que la tecnología es "una propuesta inicial, no una obligación" (sección 9).

## Leyenda

- **Estado:** Completo · Parcial · No existe.
- **Decisión** (según la sección 17 del documento):
  - **Reutilizar:** se usa tal cual.
  - **Adaptar:** se amplía o generaliza.
  - **Reemplazar:** se rehace la parte acoplada.
  - **Construir nuevo:** no existe.
- **Dependencia normativa:** Alta = cambia con la ley de cada país.

## Matriz por módulo

| # | Módulo | Estado | Qué hay hoy | Deuda técnica / brechas | Pruebas existentes | Dep. normativa | Decisión |
|---|---|---|---|---|---|---|---|
| 1 | Autenticación y sesiones | Completo | Supabase Auth, usuario sin correo, cambio de clave obligatorio, verificación en dos pasos (aal2) para administradores | Activar protección de claves filtradas y cierre por inactividad (configuración de Supabase, no código) | `dos_pasos_test`, `usuarios_test` | Baja | **Reutilizar** |
| 2 | Multiempresa y aislamiento | Completo | Todo registro lleva `company_id`; 28 políticas RLS; autorización en funciones del servidor | No existe `branch_id` (sucursal) ni almacén | `rls_test`, `bloqueo_test`, `bloqueo_resto_test`, `ventas_por_vendedor_test` | Baja | **Reutilizar** + agregar sucursal |
| 3 | Roles y permisos | Parcial | Roles super, administrador y vendedor; menús por comercio, por rol y por usuario, validados en el servidor | Faltan roles supervisor, inventario y compras; no hay permisos por sucursal ni aprobaciones (ej. anular, vender sobre límite) | `menus_test`, `menus_usuario_test`, `menus_por_rol_test` | Baja | **Adaptar** |
| 4 | Auditoría | Parcial | `audit_log` con texto descriptivo de cada acción relevante | Texto libre: sin entidad, valor anterior/nuevo ni motivo estructurado. No hay historial de precio/costo ni registro de exportaciones | Parcial en `rls_test` | Media | **Adaptar** (estructurar) |
| 5 | Catálogo de productos | Parcial | Código, 1 código de barras, categoría, unidad, costo, precios por lista, IVA/exento, stock mínimo, fotos, importación/exportación Excel, % de ganancia, eliminar/desactivar | Faltan variantes, marca, varios códigos de barras, servicios sin inventario, stock máximo y punto de reposición | `fotos_test`, `eliminar_productos_test` | Baja | **Reutilizar** + ampliar |
| 6 | Listas de precios | Parcial | Detal, mayor y listas personalizadas por comercio | Sin listas por sucursal o canal | En `funciones_test` | Baja | **Adaptar** |
| 7 | Punto de venta | Completo (mostrador) | Búsqueda/escaneo, carrito, descuentos % con tope, ventas en espera, cliente opcional, venta idempotente (`client_ref`), bloqueo de existencia con bloqueo de fila | Faltan cotizaciones y pedidos convertibles en venta, descuento por monto y tope de descuento por rol | `funciones_test` (15 ventas), `igtf_test`, `chile_test` | Alta | **Reutilizar** núcleo; **Adaptar** documentos |
| 8 | Medios de pago y multimoneda | Parcial | Efectivo $, efectivo Bs, Pago Móvil/transferencia, punto/tarjeta, Zelle, crédito; tasa guardada en cada venta; IGTF configurable; Chile filtra medios | **Acoplamiento con Venezuela en el núcleo:** medios fijos en código (`usd`, `ves`, `pm`, `zelle`), columnas `fund_usd`/`fund_ves` y conteos `{usd, ves}` en caja | `funciones_test`, `igtf_test`, `chile_test` | Alta | **Reemplazar** por un catálogo de medios de pago configurable por país |
| 9 | Devoluciones y notas de crédito | Completo | Nota de crédito ligada a la venta, control de cantidad ya devuelta, motivo obligatorio, autorización, reintegro por medio de pago o saldo | — | `funciones_test` (4 notas) | Alta | **Reutilizar** |
| 10 | Documentos fiscales | Parcial | Adaptador de proveedor con simulador: boleta, factura y nota de crédito (Chile), cola, reintentos con espera creciente, contingencia, tarea programada | **Chile:** falta el proveedor real de DTE. **Venezuela:** falta el adaptador de imprenta digital (Providencia 00093, desde 19-04-2027) | `fiscal_test`, `fiscal_contingencia_test`, `chile_test` | **Muy alta** | **Construir nuevo** (adaptadores por país) |
| 11 | Caja y turnos | Parcial | Turno por usuario con fondo, conteo por billetes según país, diferencias, redondeo Ley 20.956, cierre forzado por el administrador, conciliación de pagos con referencia | Faltan cajas físicas por sucursal, cuentas bancarias, depósitos y transferencias entre cajas. La explicación de una diferencia no es obligatoria (QA-008) | `funciones_test` (`open_shift`, `shift_expected`) | Media | **Adaptar** |
| 12 | Gastos y retiros | Parcial | Gastos y retiros de caja con categoría y medio de pago | Sin adjuntar soporte (foto de la factura) | `gastos_test` | Baja | **Adaptar** |
| 13 | Inventario | Parcial | Movimientos (kardex) por producto, ajustes con motivo, bloqueo de stock negativo, alerta de mínimo | Sin almacenes, transferencias, conteos físicos ni stock reservado. Valoración = **último costo** de compra (no promedio) | `funciones_test` (`adjust_stock`) | Media | **Construir nuevo** (almacenes y conteos) sobre el kardex actual |
| 14 | Compras y proveedores | Parcial | Proveedores, compra con costo que suma stock al registrar, estado pendiente/pagada | Sin órdenes de compra, recepción parcial, pagos parciales a proveedor ni vencimientos | `funciones_test` (`register_purchase`), `bloqueo_test` | Baja | **Construir nuevo** (OC y cuentas por pagar) |
| 15 | Clientes y cuentas por cobrar | Parcial | Ficha con RUT/RIF, historial, saldo, abonos, límite de crédito con bloqueo | Sin plazo ni vencimientos; no bloquea por deuda vencida | `funciones_test` (`customer_balance`), `rls_test` | Baja | **Adaptar** |
| 16 | Reportes | Parcial | Ventas, por producto, utilidad, libro de ventas, cuentas por cobrar, documentos fiscales; Excel y PDF | Faltan rotación y antigüedad de inventario, compras por proveedor, variación de costos y flujo de caja | Pruebas de navegador (manuales) | Media | **Adaptar** |
| 17 | Panel de Inicio | Parcial | Alertas accionables, ventas de hoy y del mes, 14 días, más vendidos | Sin comparaciones contra el período anterior ni filtros por sucursal, caja o período | Pruebas de navegador (manuales) | Baja | **Adaptar** |
| 18 | Modo sin conexión | Completo | Catálogo local, cola de ventas, comprobante provisional, envío automático sin duplicar | Falta aviso de ventas sin enviar a las 12 h y 24 h (plazo de contingencia en Venezuela) | Pruebas de navegador (manuales) | Media | **Adaptar** (pequeño) |
| 19 | Plataforma (super admin) | Completo | Comercios, país, plan (prueba/básico/pro), estado, menús, usuarios | El plan no limita usuarios, cajas ni sucursales | `funciones_test`, `menus_test` | Baja | **Reutilizar** + límites por plan |
| 20 | Tasa BCV | Completo | Tasa automática con historial, tasa manual auditada | — | En `funciones_test` (`set_rate`) | Alta | **Reutilizar** |
| 21 | API e integraciones | No existe | Solo la API interna que usa la aplicación | Falta API pública versionada (OpenAPI) y eventos con cola y reintentos para los futuros Contable y Nómina | — | Baja | **Construir nuevo** |
| 22 | Interfaz (React PWA) | Completo | React 19 + TypeScript, instalable, adaptable a teléfono | Código muy compacto: 180 líneas de más de 250 caracteres que dificultan revisar cambios. Sin pruebas de componentes | — | Baja | **Reutilizar**, ordenar gradualmente al tocar cada pantalla |
| 23 | Operación y calidad | Parcial | Despliegue automático (Vercel), migraciones numeradas, baterías SQL que se deshacen solas, informes de revisión | Sin integración continua (las pruebas se corren a mano); restauración de respaldos no probada; sin registro de decisiones técnicas (ADR) ni changelog | — | Baja | **Construir nuevo** |

## Casos críticos de aceptación del documento (sección 15.2)

| ID | Escenario | Estado hoy | Evidencia / brecha |
|---|---|---|---|
| QA-001 | Venta pagada en caja abierta | Cumple | `register_sale` transaccional e idempotente; descuenta stock y registra pago; `funciones_test` |
| QA-002 | Pago dividido entre dos medios | Cumple | Pago mixto con validación del total e IGTF; `igtf_test` |
| QA-003 | Venta a crédito sobre límite | Cumple en parte | Bloquea; no existe la alternativa de "aprobación de supervisor" |
| QA-004 | Devolución parcial | Cumple | Controla la cantidad ya devuelta; ajusta stock y saldo |
| QA-005 | Dos ventas simultáneas de la última unidad | Cumple por diseño | Bloqueo de fila (`for update`); **falta prueba automática de concurrencia** |
| QA-006 | Usuario de empresa A consulta empresa B | Cumple | RLS; `rls_test` y revisión de la API publicada |
| QA-007 | Cambio de tasa | Cumple | La tasa se guarda en cada venta y no se recalcula |
| QA-008 | Cierre de caja con diferencia | Cumple en parte | Calcula y avisa al administrador; la explicación no es obligatoria |
| QA-009 | Recepción parcial de compra | No aplica aún | No existen órdenes de compra |
| QA-010 | Integración contable caída | Cumple en parte | Los documentos fiscales ya usan cola con reintentos; no hay integración contable |

## Resumen por decisión

- **Reutilizar (8):** autenticación, aislamiento, punto de venta, devoluciones, plataforma, tasa BCV, interfaz y catálogo base.
- **Adaptar (9):** roles, auditoría, listas de precios, caja, gastos, clientes y CxC, reportes, panel y modo sin conexión.
- **Reemplazar (1):** medios de pago fijos en código, por un catálogo configurable por país.
- **Construir nuevo (5):** sucursales y almacenes, órdenes de compra y cuentas por pagar, adaptadores fiscales reales
  (Venezuela y Chile), API y eventos, e integración continua.

## Riesgos principales

1. **Sucursales y almacenes** tocan casi todas las tablas, políticas y funciones. Plan: cada comercio recibe una "sucursal
   principal" y un "almacén principal" por defecto, de modo que los comercios actuales no noten cambios. Cada paso
   necesita su batería de pruebas y una comparación de resultados antes y después.
2. **Plazo fiscal de Venezuela (19-04-2027).** El manual técnico de las imprentas digitales aún no está publicado. Hay que
   elegir la imprenta y pedir su ambiente de pruebas cuanto antes.
3. **Medios de pago fijos en código.** Cambiarlos afecta la caja, los reportes y el modo sin conexión. Conviene hacerlo
   antes de sumar sucursales o países.
4. **Sin integración continua.** Hoy una regresión depende de que alguien corra las pruebas a mano.

## Orden de trabajo propuesto (Fase 1 · Fundaciones)

1. Integración continua: compilación y las 18 baterías SQL en cada cambio (sin tocar producción).
2. Auditoría estructurada: entidad, valor anterior/nuevo y motivo; historial de precio y costo; registro de exportaciones.
3. Aviso de ventas sin enviar (12 h / 24 h) en el modo sin conexión.
4. Catálogo de medios de pago por país (reemplaza los medios fijos en código).
5. Diseño y migración de sucursales y almacenes, con sucursal principal por defecto.
6. Nuevos roles: supervisor, inventario y compras.

Cada punto se presentará antes con su plan, migración y pruebas, se probará en La fortaleza y se publicará solo con aprobación.

## Validaciones legales pendientes (no se suponen)

- **Venezuela:**
  - Imprenta digital a usar y su manual técnico.
  - Fecha exacta de vigencia de la Providencia 00093.
  - Alícuota vigente del IGTF.
  - Si existe alguna obligación de registro del software (la Providencia 00084 eliminó la homologación obligatoria).
- **Chile:** proveedor de DTE real y su certificación ante el SII.
- **Valoración de inventario:** confirmar con un contador si basta con el último costo o si se requiere costo promedio.
