# Respaldos y recuperación ante desastres

Última revisión: 23/12/2026. Revisar cada tres meses y después de cualquier cambio de plan en Supabase.

## 1. Estado actual (revisado con la API de administración de Supabase, solo lectura)

| Qué | Estado |
| --- | --- |
| Proyecto | «Sistema Administrativo», us-east-1, Postgres 17, saludable |
| Tamaño de la base | 23 MB (más 13 kB en archivos: logos y fotos) |
| Respaldos diarios guardados por Supabase | **Ninguno** (la lista de respaldos está vacía) |
| Recuperación a un momento exacto (PITR) | **Desactivada** |
| Respaldo por comercio en la aplicación | Sí (043): Configuración → «Respaldo de tus datos», en Excel |
| Código y estructura de la base | En GitHub: las 43 migraciones recrean todas las tablas, funciones, permisos y tareas programadas |

**Riesgo principal:** si hoy se borrara o dañara la base de producción, Supabase no tiene una copia de donde restaurarla. Se podría reconstruir la estructura desde GitHub, pero **los datos (ventas, productos, clientes, usuarios) se perderían**, salvo lo que cada comercio haya descargado en Excel.

La lista vacía corresponde al plan gratuito de Supabase, que no guarda respaldos. El plan de la organización solo lo puede ver el dueño de la cuenta en el panel.

## 2. Qué hay que hacer (decisión del dueño de la cuenta de Supabase)

1. **Pasar el proyecto al plan Pro** (panel de Supabase → Organization → Billing). Incluye respaldos diarios que se guardan 7 días y se restauran con un clic.
2. **Opcional, cuando haya más comercios:** activar PITR (Project Settings → Add-ons → Point in Time Recovery). Permite volver a cualquier minuto de los últimos 7 días; tiene costo adicional mensual y requiere el plan Pro y un tamaño de cómputo «Small» o mayor.
3. Después del cambio, comprobar en Database → Backups que al día siguiente aparezca el primer respaldo diario, y anotar la fecha en este documento.

Mientras tanto (y también después, como copia propia fuera de Supabase), el dueño puede sacar un respaldo completo **desde su propio computador** una vez por semana:

```bash
npx supabase login
```

```bash
npx supabase db dump --linked --data-only -f respaldo-datos-$(date +%F).sql
```

(Requiere `npx supabase link --project-ref sylyphplrqmmzgaxcpsq` una vez y la contraseña de la base, que pide en pantalla.) El archivo contiene datos de clientes: guardarlo cifrado y fuera del computador (por ejemplo, un disco o carpeta privada). **No** se automatiza en GitHub, porque exigiría guardar allí la contraseña de la base de producción.

## 3. Qué cubre cada respaldo

| Situación | Con qué se recupera |
| --- | --- |
| Un comercio borra o modifica datos por error | Restaurar el respaldo diario en un proyecto nuevo de Supabase, copiar solo los datos de ese comercio y volver a cargarlos (lo hace el soporte técnico). El Excel del comercio sirve para revisar qué cambió |
| Se borra una tabla o la base completa | Restaurar el respaldo diario (o PITR al minuto anterior) |
| Una migración nueva rompe algo | Toda migración se prueba antes en la base local con 36 baterías y 21 recorridos; si aun así falla, restaurar el respaldo del día o corregir con una migración nueva |
| Se pierde la cuenta o el proyecto de Supabase | Crear un proyecto nuevo, aplicar las 43 migraciones desde GitHub y cargar el último `respaldo-datos-*.sql` propio |
| Se cae internet en el local | No hace falta recuperar nada: las ventas quedan guardadas en el equipo (IndexedDB) y se envían solas al volver la conexión |
| Se cae Vercel | La aplicación instalada sigue abriendo y vendiendo sin conexión; al volver Vercel no hay que restaurar nada |

## 4. Restaurar paso a paso

### 4.1 Desde un respaldo diario o PITR de Supabase
1. Avisar a los comercios que el sistema estará en mantenimiento (las ventas sin conexión se guardan en los equipos y se envían después).
2. Panel de Supabase → Database → Backups → elegir el respaldo (o la hora, con PITR) → Restore. El proyecto queda sin servicio unos minutos.
3. Al terminar, comprobar:
   - que esté la última migración (043): `select count(*) from pg_proc where proname = 'company_backup';` debe dar 1;
   - que las tres tareas programadas estén activas: `select jobname, active from cron.job;` (documentos-fiscales, tasa-bcv, limpiar-errores);
   - que la cola fiscal avance: `select status, count(*) from fiscal_documents group by 1;`
4. Correr la prueba de humo desde GitHub (Actions → «Humo en producción» → Run workflow).
5. Entrar con un usuario de prueba y revisar ventas, inventario y reportes.
6. Las ventas hechas sin conexión después del respaldo se reenvían solas desde los equipos; no se duplican (cada venta tiene su número único en el equipo).

**Ojo:** todo lo registrado entre el respaldo y el desastre se pierde (hasta 24 horas con respaldo diario; minutos con PITR). Los documentos fiscales ya emitidos ante el SII o el SENIAT en ese lapso siguen siendo válidos: hay que volver a registrarlos con su folio o número de control, que aparecen en el comprobante entregado al cliente y en el portal del proveedor fiscal.

### 4.2 Proyecto nuevo desde cero
1. Crear el proyecto en Supabase (misma región, us-east-1).
2. Aplicar las migraciones en orden: `supabase/migrations/001_…` a `043_…`.
3. Cargar el último respaldo propio de datos (`psql … -f respaldo-datos-AAAA-MM-DD.sql`).
4. Volver a crear lo que no vive en las migraciones:
   - las claves de los proveedores fiscales (las guarda el super admin desde Comercios → Facturación; están en el Vault y **no** salen en el respaldo de datos);
   - la configuración de Auth: inicio de sesión con contraseña, MFA con TOTP y la URL del sitio `https://sistema.servtecgs.cl`;
   - los usuarios de Auth: si el respaldo de datos no los incluye, cada usuario recibe una contraseña nueva del administrador de su comercio.
5. En Vercel, cambiar `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY` (la clave pública) por los del proyecto nuevo y volver a publicar. **Nunca** poner la clave `service_role` en Vercel.
6. Seguir los pasos 3 a 5 del punto 4.1.

## 5. Simulacro

Cada tres meses, restaurar el último respaldo en un proyecto aparte (no en producción), revisar que las cifras de un reporte coincidan con producción y anotar aquí la fecha y el tiempo que tomó.

| Fecha | Respaldo usado | Tiempo total | Resultado |
| --- | --- | --- | --- |
| (pendiente: primer simulacro después de activar los respaldos diarios) | | | |
