# Informe de revisión · Administrativo (ServTec GS)

**Fecha:** 28 de noviembre de 2026 · **Sistema:** https://sistema.servtecgs.cl · **Alcance:** seguridad, pruebas completas y comparación con la normativa y los sistemas de Venezuela.

---

## 1. Resumen

| Área | Resultado |
|---|---|
| Seguridad del servidor | **Sin fallas.** 26 ataques directos a la API con sesiones reales: todos bloqueados. |
| Datos entre comercios | **Aislados.** Un comercio no ve ni toca datos de otro. |
| Permisos por rol y menú | **Correctos** en las 11 secciones, también en el servidor. |
| Cálculos de dinero | **Exactos.** Venta, IVA, IGTF, pago mixto, devolución y cierre de caja verificados céntimo a céntimo. |
| Página publicada | **Corregido hoy:** se agregaron las cabeceras de seguridad que faltaban. |
| Tasa BCV automática | **Funciona sola** (verificada la ejecución programada de las 17:00 UTC). |
| Normativa | **Atención:** la factura fiscal debe emitirse con una imprenta digital autorizada (nueva Providencia SNAT/2026/00093). Es el pendiente más importante. |

---

## 2. Seguridad

### 2.1 Lo que se probó y salió bien

**Desde afuera, sin sesión (como un desconocido con la clave pública):**
- No se puede leer ningún dato ni ejecutar funciones.
- El **registro público está desactivado**: nadie puede crearse una cuenta.
- Solo están expuestos los datos de la aplicación. Las áreas internas (`auth`, `storage`, `net`, `cron`) no son accesibles por la API. GraphQL está desactivado.

**Con la sesión real de un vendedor y de un administrador, saltándose la app (26 intentos):**
- No pueden subirse de rol, cambiar su menú, editar el comercio, cambiar la tasa (el vendedor), crear usuarios ni cambiar contraseñas ajenas.
- Un administrador no puede crear comercios ni cambiar el menú de su comercio.
- Nadie puede ejecutar la tarea interna de la tasa BCV.
- El vendedor no ve costos ni cambia precios. Nadie cambia existencias sin un movimiento registrado.
- No se pueden insertar ventas ni pagos falsos, ni borrar o modificar ventas, ni borrar o falsificar el registro de actividad.
- Una venta con **precio o tasa inventados se rechaza**: el servidor recalcula todo.
- No se pueden listar ni subir archivos ajenos, ni subir archivos que no sean imágenes (por ejemplo, HTML con código).

**Configuración de acceso (Supabase):** contraseñas de mínimo 8 caracteres con mayúsculas, minúsculas y números; sin usuarios anónimos; cierre de sesión por inactividad (15 minutos) en la app.

**Código:** sin uso de HTML inseguro ni `eval`; exportaciones a CSV protegidas contra fórmulas maliciosas; ninguna clave secreta en el repositorio ni en su historial.

### 2.2 Corregido en esta revisión

1. **Cabeceras de seguridad en la página publicada.** Antes solo tenía HTTPS forzado. Ahora también tiene:
   - política de contenido (CSP): solo se cargan archivos del propio sistema, de Supabase y de Google Fonts;
   - protección contra *clickjacking*: el sistema no se puede mostrar dentro de otra página;
   - `nosniff`, política de referencia y permisos (solo cámara, para las fotos).

   Se verificó en producción que no bloquean nada legítimo: Excel, importación, fotos, comprobantes y reportes.
2. **Funciones de internet de la base de datos (pg_net).** Se intentó retirar el permiso a los usuarios de la app. Supabase no permite quitar ese permiso de origen, pero se comprobó que **no son accesibles desde afuera**: la API las rechaza.

### 2.3 Recomendaciones de seguridad (pendientes)

| Prioridad | Recomendación | Quién |
|---|---|---|
| Alta | **Verificación en dos pasos (código en el teléfono) para el super admin.** Supabase ya la tiene activada; falta agregar la pantalla en la app. | Desarrollo |
| Alta | En Supabase, **Authentication → URL Configuration → Site URL**: cambiar `http://localhost:3000` por `https://sistema.servtecgs.cl`. Afecta los correos de recuperación de contraseña. | Tú, en el panel |
| Alta | **Revocar los tokens de Supabase viejos** que ya no se usan (Account → Access Tokens). | Tú, en el panel |
| Media | **Plan Pro de Supabase** antes de tener clientes pagando: respaldos diarios con restauración a un punto en el tiempo y bloqueo de contraseñas filtradas. | Decisión comercial |
| Media | Avisos de dependencias: 4 moderados, solo en la herramienta que **arma** la app (no llegan al usuario). La app publicada tiene 0. Actualizar cuando salga una versión compatible del módulo sin internet. | Desarrollo |
| Baja | Registro de errores en producción (saber cuándo a un cliente le falla algo sin que llame). | Desarrollo |

---

## 3. Pruebas funcionales

### 3.1 Base de datos (10 baterías)

Todas en verde:
- separación entre comercios y roles;
- cálculos de venta: IVA, IGTF parcial, descuentos combinados, listas de precios, crédito y límite, numeración consecutiva, protección contra duplicados;
- devoluciones con clave de administrador;
- caja y retiros;
- logos;
- usuarios: editar y eliminar;
- menú por comercio y por usuario;
- bloqueo en el servidor de las 11 secciones;
- gastos;
- fotos de productos.

### 3.2 Recorrido real en la app (cuentas de prueba, Ferretería Demo)

| Paso | Resultado |
|---|---|
| Vendedor abre turno con fondo de $20 y Bs 500 | OK |
| Venta de 2 bombillos ($2,00 c/u) con pago mixto | **Total $4,64** = $4,00 + IVA 16 % $0,64 |
| Pago $2 en efectivo | IGTF 3 % solo sobre lo aplicado: **$0,06** (sobre $1,94) |
| Resto en bolívares a tasa BCV 926,36 | **Bs 2.501,17** |
| Devolución de 1 bombillo con clave errónea | Rechazada |
| Devolución con la clave del administrador | Nota de crédito **NC-FD-00005** por $2,32; existencia −2 +1 |
| Retiro de Bs 10 y cierre de turno | Esperado **$19,68** y **Bs 2.991,17** (cuadra con el cálculo manual) |
| Las 15 pantallas de vendedor y administrador | Cargan sin un solo error del servidor |
| Exportar Excel, importar Excel o CSV, foto de producto, reportes | OK, también con las cabeceras de seguridad en producción |
| Tasa BCV automática | Se ejecutó sola a las 17:00 UTC |
| Aviso de versión nueva de la app | Aparece y actualiza correctamente |

---

## 4. Normativa venezolana (vigente a noviembre de 2026)

> Fuentes: notas de firmas de consultoría y proveedores de software (se citan al final). **No se pudo leer el texto oficial de la Gaceta**; antes de implementar lo fiscal conviene confirmarlo con un contador.

**Lo que cambió:**
- **Providencia SNAT/2026/00084** (Gaceta 43.435, agosto de 2026): elimina el régimen de homologación y autorización de los proveedores de software de facturación.
- **Providencia SNAT/2026/00093** (Gaceta 43.484, 21 de octubre de 2026): las **máquinas fiscales dejan de ser obligatorias**. El comercio elige entre:
  - medios digitales o electrónicos: el portal del SENIAT o una **imprenta digital o proveedor tecnológico autorizado**, que **asigna el número de control**;
  - máquina fiscal, si ya la tiene o la prefiere.

  Los talonarios en papel quedan solo para contingencias. Según las fuentes, entraría en vigencia unos 180 días después de publicada (alrededor de **abril de 2027**). Una sola fuente señala la fecha exacta del 19 de abril de 2027.
- **Factura (artículo 8, según las fuentes):** denominación "Factura"; numeración consecutiva; **número de control** (en medios digitales, lo asigna el autorizado); nombre, domicilio fiscal y RIF del emisor; **fecha (8 dígitos) y hora**; nombre o razón social y **RIF del comprador**; descripción y montos.
- **Providencia SNAT/2024/000102** (diciembre de 2024): regula la factura digital y las imprentas digitales.

**Qué significa para el sistema:** hoy emite una **nota de entrega no fiscal**, y el campo "Nº de control" ya dice *"asignado por la imprenta digital"*. Para emitir **facturas fiscales** sin máquina fiscal, el camino es **integrarse por API con una imprenta digital autorizada**. El sistema envía la venta, la imprenta devuelve el número de control y el documento válido. Es el mismo camino que siguen los sistemas grandes del país.

---

## 5. Comparación con sistemas usados en Venezuela

| Función | Saint / Valery / Profit / Gálac / A2 | Administrativo hoy |
|---|---|---|
| Ventas en $ y Bs con tasa BCV automática | Sí | **Sí** |
| IGTF 3 % sobre lo aplicado | Sí | **Sí** |
| Pago Móvil, Zelle, punto de venta, efectivo, crédito | Sí | **Sí** (con conciliación manual) |
| Turnos de caja con arqueo | Sí | **Sí** |
| Funciona sin internet | Pocos | **Sí** |
| En la nube, multicomercio, desde el teléfono | Pocos | **Sí** |
| Permisos por usuario y sección | Sí | **Sí**, bloqueados en el servidor |
| Factura fiscal (imprenta digital o máquina fiscal) | Sí | **No**: pendiente principal |
| Retenciones de IVA (75 % / 100 %) y comprobantes | Sí | No |
| Libro de compras y ventas con formato SENIAT, TXT para declarar | Sí | Parcial (libro de ventas en reportes) |
| Notas de débito | Sí | No |
| Retenciones de ISLR | Sí (los administrativos) | No |
| Cotizaciones o presupuestos | Sí | No |
| Lotes y vencimientos (farmacias, alimentos) | Algunos | No |
| Varias sucursales o almacenes | Sí | No |
| Productos por peso (balanza) | Algunos | Parcial (cantidades decimales) |
| Verificación automática de Pago Móvil con el banco | Algunos | No |

---

## 6. Recomendaciones de implementación (en orden)

1. **Factura fiscal con imprenta digital autorizada** (antes de abril de 2027). Implica:
   - elegir un proveedor autorizado con API;
   - enviar cada venta, recibir el número de control y guardar el PDF;
   - emitir notas de crédito y débito fiscales;
   - modo contingencia sin internet, emitiendo la factura al reconectar.

   Mientras tanto, se sigue emitiendo la nota de entrega actual.
2. **Datos fiscales del cliente:** agregar **domicilio fiscal** y validar el **RIF** (formato J-/V-/E-/G-/P- con dígito verificador). La factura los exige.
3. **Retenciones de IVA:** registrar la retención cuando un **contribuyente especial** le compra al comercio (75 % o 100 %) y, si el comercio es especial, emitir comprobantes en sus compras y el **TXT** para el portal del SENIAT.
4. **Libro de compras y libro de ventas** con el formato del SENIAT, descargables en Excel, incluyendo retenciones y notas.
5. **Verificación en dos pasos para el super admin** (seguridad).
6. **Cotizaciones o presupuestos** que se convierten en venta, y envío por WhatsApp.
7. **Notas de débito** y **cuentas por pagar** con vencimientos.
8. **Lotes y vencimientos** (farmacias, víveres) y **varios almacenes o sucursales**.
9. **Verificación automática de Pago Móvil** con la API del banco.
10. **Alícuota reducida del 8 %**, como tercera opción de IVA por producto, si algún cliente la necesita.

---

### Fuentes
- [Forvis Mazars: derogatoria de sistemas homologados (SNAT/2026/00084)](https://www.forvismazars.com/ve/es/insights/forvis-mazars-insights/fmi-0726-derogatoria-de-sistemas-homologados)
- [Baker McKenzie: SENIAT repeals rules for invoice system providers](https://www.bakermckenzie.com/en/insight/publications/2026/08/venezuela-seniat-repeals-rules-for-invoice-system-providers)
- [Crowe: análisis de la Providencia SNAT/2026/00093](https://www.crowe.com/ve/news/analisis-de-la-nueva-providencia-administrativa-snat202600093)
- [El Diario: las máquinas fiscales ya no serán obligatorias](https://eldiario.com/2026/10/22/eliminacion-maquinas-fiscales-venezuela/)
- [Gálac: la máquina fiscal deja de ser obligatoria](https://galac.com/galac-blog/facturacion-en-venezuela-2026-la-maquina-fiscal-deja-de-ser-obligatoria-nueva-providencia-snat-2026-00093-ve/)
- [IVECOFI: Providencia SNAT/2026/00093](https://tributos.ivecofi.net/informacion/legislacion/providencias/pa-2026-93)
- [Leonardo Tapia: requisitos de la factura según la 00093](https://leonardotapia.info/blog/requisitos-de-la-factura-providencia-snat-2026-00093)
- [Consultores WHB: guía de la Providencia 00093](https://www.consultoreswhb.com/nuevas-normas-de-facturacion-2026-providencia-seniat-00093/)
- [Marambio HLB: SENIAT dicta la Providencia 00093](https://www.marambio-hlb.com/seniat-dicta-la-providencia-snat-2026-00093-sobre-emision-de-facturas-y-documentos-fiscales-gaceta-oficial-n-43-484/?lang=es)
- [LEĜA Abogados: Providencias sobre facturación digital (2024)](https://lega.law/perspectivas-lega/aspectos-relevantes-pa-facturacion-digital/)
- [Odoo: localización Venezuela (retenciones, libros, TXT)](https://apps.odoo.com/apps/modules/19.0/l10n_ve_full)
