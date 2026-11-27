# Informe de auditoría — Caja Clara (demo)

Fecha: 27/11/2026 · Resultado final: **92 pruebas automáticas, 0 fallas** (más la prueba general de todos los flujos).

## Fallas encontradas y corregidas

### Seguridad
| # | Falla | Riesgo | Corrección |
|---|---|---|---|
| 1 | Al cerrar sesión, el carrito y el cliente seleccionado pasaban al siguiente usuario, aunque fuera de **otro comercio** | Alto: mezcla de datos entre clientes y descuento de inventario ajeno | La sesión se limpia por completo al entrar, salir o cambiar de comercio; la venta valida que cada producto sea del comercio |
| 2 | Las acciones de administrador y super admin no verificaban el rol (solo se ocultaba el botón) | Alto: un empleado podía ejecutarlas desde la consola del navegador | Verificación de rol en cada acción sensible (14 acciones probadas) |
| 3 | Nombre de lista de precios sin validar se insertaba en el HTML | Alto: ejecución de código (XSS) | Solo letras, números y espacios; identificador interno saneado; todo texto escapado |
| 4 | Reportes CSV podían contener fórmulas de Excel (`=HYPERLINK(...)`) | Medio: inyección de fórmulas al abrir en Excel | Los textos que empiezan con `= + - @` se neutralizan |
| 5 | Sin límite de intentos de inicio de sesión | Medio: adivinar contraseñas | Bloqueo de 60 segundos tras 5 intentos fallidos |
| 6 | La sesión no expiraba nunca | Medio: equipo desatendido en caja | Cierre automático tras 15 minutos sin uso y sesión máxima de 12 horas |
| 7 | Un comercio suspendido seguía con su sesión abierta al recargar | Medio | Al cargar se verifica que el usuario y el comercio estén activos |
| 8 | Contraseñas generadas con `Math.random` y de 7 caracteres | Bajo | Generador criptográfico, 10 caracteres con mayúsculas, minúsculas y números |
| 9 | Contraseña propia aceptaba 4 caracteres | Bajo | Mínimo 8 caracteres con letras y números |
| 10 | "Reiniciar demo" borraba todo sin confirmar | Bajo | Pide confirmación |
| 11 | Entrar como administrador (soporte) no quedaba guardado en el registro | Bajo | Se guarda la entrada y la salida |

### Cálculos y datos
| # | Falla | Corrección |
|---|---|---|
| 12 | Devolver una venta **a crédito** permitía reintegrar efectivo y la deuda seguía igual | En ventas a crédito la devolución se descuenta de la deuda |
| 13 | Devolución en efectivo sin turno abierto quedaba fuera de toda caja | Exige turno abierto |
| 14 | El IVA de Configuración no se aplicaba (siempre 16%) y 0% se guardaba como 16% | Los productos gravados usan el IVA del comercio; acepta 0–100% |
| 15 | El comprobante mostraba el IVA actual, no el de la venta | Muestra el porcentaje con que se vendió |
| 16 | Comercios nuevos numeraban notas de crédito como `NC-...-NaN` | Numeración inicializada y migración de datos existentes |
| 17 | Reportes sumaban columnas sin sentido (precios unitarios, ticket promedio) | Cada reporte define qué columnas se totalizan |
| 18 | Listas de precios personalizadas se mostraban como "Detal" | Se muestra el nombre real de la lista |
| 19 | Importación leía `1.234,56` como 1,23 y aceptaba códigos repetidos | Lectura correcta de miles y decimales; omite repetidos e inválidos |
| 20 | Importar cambiaba existencias sin dejar rastro; devoluciones no salían en movimientos | Ambos aparecen en Movimientos de inventario |
| 21 | Códigos de producto duplicados, costos negativos y billetes negativos permitidos | Validados |
| 22 | Abonos mayores a la deuda permitidos | Rechazados |
| 23 | Ventas de ejemplo con hora futura y numeración fuera de orden cronológico | Corregido en los datos de ejemplo |
| 24 | "Más vendidos" y ventas del panel no restaban devoluciones | Corregido |
| 25 | Fecha vacía en reportes dejaba la tabla en blanco | Se conserva la fecha anterior |

### Funciones que faltaban
- Editar clientes y proveedores (solo administrador).
- Ver turnos en curso de los cajeros desde Caja y turnos.
- Copiar accesos funciona aunque el navegador bloquee el portapapeles.

## Límites de seguridad propios de un demo (se resuelven en la versión real)
Este archivo funciona solo en el navegador; cualquier persona con acceso al equipo puede abrir las herramientas del navegador y leer o cambiar los datos. Por eso, en la implementación real:

1. **Autenticación en el servidor**, con contraseñas cifradas (Argon2 o bcrypt), nunca guardadas en texto.
2. **Separación por comercio en la base de datos** (cada consulta filtrada por comercio a nivel de servidor).
3. **HTTPS obligatorio**, tokens de sesión con expiración y cierre remoto de sesiones.
4. **Doble factor (2FA)** para el super admin y los administradores.
5. Límite de intentos y bloqueo en el servidor; alertas de accesos sospechosos.
6. Registro de actividad inalterable en el servidor y respaldos cifrados (conservación de 10 años).
7. Cambio obligatorio de la contraseña entregada en el primer inicio de sesión.

## Cómo volver a correr las pruebas
Requieren Node.js y Playwright:

```bash
node pruebas/auditoria-1-seguridad.js
node pruebas/auditoria-2-calculos.js
```

## Actualización: 20 mejoras de administrador y vendedor
Resultado: **155 pruebas automáticas, 0 fallas** (43 de seguridad, 49 de cálculos y 63 de las mejoras nuevas).

**Vendedor:** código de barras con Enter, cantidad escribible, descuentos con tope, búsqueda de cliente por cédula, ventas en espera, retiros y gastos del turno, ticket de 80 mm, comprobante por WhatsApp, devolución autorizada con la clave del administrador, aviso al salir con el turno abierto, Mi cuenta (cambio de contraseña) y vista de clientes sin deudas ajenas.

**Administrador:** alertas en el inicio, gastos y utilidad neta, tope de descuento, límite de crédito por cliente, desactivar productos, código de barras aparte, cerrar el turno de otro cajero, reporte de turnos, reporte de descuentos, logo y mensaje en el comprobante, y filtros de ventas por vendedor, método de pago y fechas.

Falla de uso encontrada durante las pruebas y corregida: tras escanear un código inexistente, el texto quedaba en el buscador y el siguiente escaneo fallaba; ahora queda seleccionado para que el próximo escaneo lo reemplace.
