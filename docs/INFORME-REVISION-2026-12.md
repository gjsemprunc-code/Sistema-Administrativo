# Informe de revisión de seguridad y funcionamiento — diciembre 2026

Revisión completa del código, la base de datos y el sitio publicado (https://sistema.servtecgs.cl), con pruebas automáticas y cambios aplicados.

## Resumen

| Área | Resultado |
|---|---|
| Base de datos: separación entre comercios | Correcta. Todas las tablas con seguridad por fila; las funciones privilegiadas fijan su ruta de búsqueda. |
| Base de datos: separación entre vendedores | **Corregido.** Un vendedor podía leer (fuera de la pantalla) las ventas de sus compañeros. |
| Rendimiento de la base | **Mejorado.** 29 índices nuevos y políticas que evalúan el usuario una sola vez por consulta. |
| Inicio de sesión | Correcto: registro público cerrado, contraseñas con mayúscula, minúscula y número, verificación en dos pasos, rotación de sesiones. |
| Archivos (logos y fotos) | Correctos: solo PNG, JPG y WEBP (sin SVG), cada comercio en su carpeta. |
| Sitio publicado | Cabeceras completas (CSP, HSTS, anti-incrustación, nosniff); no expone archivos internos ni claves secretas. |
| Página (código) | Sin HTML inyectado ni `eval`; enlaces de WhatsApp y correo codificados; CSV protegido contra fórmulas. **Mejorado:** se borra la copia local al cerrar sesión. |
| Dependencias | `npm audit`: 0 vulnerabilidades. |
| Venezuela | **Mejorado:** porcentaje del IGTF configurable (por defecto 3 %). |
| Chile | **Mejorado:** aviso de boleta obligatoria en todas las ventas y RUT del comprador en boletas sobre 135 UF. |

## Hallazgo principal: ventas visibles entre vendedores (corregido)

La pantalla de Ventas mostraba al vendedor solo sus ventas, pero ese filtro se hacía en el navegador: la base entregaba
las ventas, pagos e ítems de todo el comercio a cualquier vendedor con el menú Ventas, Caja o Clientes. Alguien con
conocimientos técnicos podía verlas consultando la API con su propia sesión. No afectaba a otros comercios.

Corrección (migración 023): el vendedor lee sus propias ventas y, si tiene Clientes, las ventas asignadas a un cliente
(las necesita para revisar cuentas y cobrar créditos). El administrador sigue viendo todo. Ítems, pagos, notas de crédito
y documentos fiscales siguen la misma regla. Verificado con la batería nueva `ventas_por_vendedor_test.sql` (antes: el
vendedor veía 3 de 3 ventas; después: la suya y la del cliente) y con pruebas reales contra la API publicada.

## Cambios aplicados

- **Migración 023** (`023_revision_seguridad.sql`): políticas de ventas y su detalle; las 28 políticas evalúan `auth.uid()`,
  `my_company()`, `is_admin()` e `is_super()` una vez por consulta; 29 índices en llaves foráneas; funciones internas sin
  acceso anónimo.
- **Migración 024** (`024_igtf_configurable.sql`): columna `igtf_rate` (0 a 10 %, por defecto 3), usada por `register_sale`
  y editable en Configuración. Los comprobantes ya no imprimen "3 %" fijo.
- **Página**: al cerrar sesión se borra la copia local del catálogo y del perfil (las ventas sin enviar se conservan y se
  envían la próxima vez que ese usuario entre); campo del porcentaje del IGTF; avisos de Chile.

## Normativa revisada

- **Venezuela.** La Providencia SNAT/2026/00084 eliminó la homologación obligatoria de software de facturación (ya
  descrita en el informe de noviembre); la Providencia 00071 sigue vigente. El sistema no dependía de la homologación.
  En 2026 se discutió una reforma de la ley del IGTF; por eso el porcentaje quedó configurable. Confirmar la alícuota
  vigente en la Gaceta Oficial o el SENIAT antes de cambiarla.
- **Chile.** Desde la Resolución Exenta N.º 12 de 2025 (vigente desde mayo de 2025) se debe entregar boleta en todas las
  ventas, también con tarjeta. La configuración lo recuerda mientras la emisión no esté activada. En boletas sobre 135 UF el
  RUT del comprador debe coincidir (Ley 21.713): el cobro lo exige. El valor de la UF está aproximado en
  `app/src/lib/country.ts` (`UF_APROX_CLP`) y conviene actualizarlo una vez al año.

## Pruebas ejecutadas

- **Base de datos:** 16 baterías (`supabase/tests/`), 181 comprobaciones, todas correctas, también con las migraciones nuevas.
- **API publicada (solo lectura):** 17 intentos de lectura no autorizada como anónimo y como vendedor; todos rechazados o limitados.
  Los intentos de escritura no se lanzaron contra producción; están cubiertos por las baterías, que se deshacen solas.
- **Navegador (versión nueva contra la base real):** 32 controles: venta con pago mixto e IGTF, comprobante, lista de ventas,
  cierre de caja, borrado de la copia local al salir, las 12 pantallas del administrador, 9 reportes, teléfono sin desbordes
  y sin errores. Vista de Chile simulada (sin guardar nada): 6 controles.
- **Compilación** (TypeScript y Vite) y `npm audit`: correctos.

## Recomendaciones pendientes (no requieren código)

- Activar en Supabase la protección contra contraseñas filtradas (HaveIBeenPwned) y el cierre de sesión por inactividad,
  si el plan lo permite.
- La extensión `pg_net` está en el esquema `public` (así la instala Supabase); no representa un riesgo con las políticas actuales.
- Crear un comercio chileno de prueba para probar Chile de punta a punta en la interfaz.

## Fuentes

- [El Nacional: facturación digital y SENIAT (diciembre 2026)](https://www.elnacional.com/2026/12/facturacion-digital-simplificacion-contribuyentes-fiscalizacion-seniat/)
- [Lixie: SENIAT elimina la homologación de software](https://www.lixie.io/blog/el-blog-de-lixie-1/seniat-elimina-la-homologacion-obligatoria-de-sistemas-de-facturacion-195)
- [Diario Las Américas: reforma de impuestos en Venezuela (julio 2026)](https://www.diariolasamericas.com/america-latina/nueva-ley-impuestos-caos-la-economia-venezuela-n4245986)
- [Laudus: boletas electrónicas y Transbank, exigencias del SII en 2026](https://laudus.cl/contenidos/ventas-inventario/sii-nuevas-boletas-y-vales-transbank/)
- [BioBioChile: SII ajusta la normativa de entrega de boletas (abril 2025)](https://www.biobiochile.cl/noticias/economia/actualidad-economica/2025/04/29/luego-de-varias-criticas-sii-ajusta-normativa-sobre-entrega-fisica-o-digital-de-boleta-en-el-comercio.shtml)
- [Manager+: cambios en la normativa de boleta electrónica](https://ayuda.managermas.cl/es/articles/11146165-cambios-en-la-normativa-de-boleta-electronica)
