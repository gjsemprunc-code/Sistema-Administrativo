import { test, expect, sql, ir } from './ayuda'
import readXlsxFile from 'read-excel-file/node'

const VE = "company_id='11111111-1111-4111-8111-111111111111'"

test('Respaldo: el administrador descarga un Excel con una hoja por tabla que cuadra con la base', async ({ entrar }) => {
  const p = await entrar('e2e.admin'); await ir(p, 'Configuración')
  await expect(p.locator('#respaldo')).toContainText('Cada descarga queda en el registro de actividad')
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#rs-go')])
  expect(dl.suggestedFilename()).toMatch(/^Respaldo_Bodega_Prueba_\d{4}-\d{2}-\d{2}_al_\d{4}-\d{2}-\d{2}\.xlsx$/)
  const libro = await readXlsxFile(await dl.path())
  const hoja = (n: string) => libro.find((h) => h.sheet === n)!.data
  expect(libro.map((h) => h.sheet)).toEqual(['Comercio', 'Productos', 'Existencias', 'Clientes', 'Proveedores', 'Ventas', 'Detalle de ventas', 'Pagos',
    'Devoluciones', 'Detalle de devoluciones', 'Compras', 'Detalle de compras', 'Gastos', 'Documentos fiscales'])
  expect(hoja('Comercio')[1]).toEqual(['Comercio', 'Bodega Prueba'])
  // una fila por registro (más el encabezado) y los totales cuadran con la base
  expect(hoja('Productos').length - 1).toBe(Number(sql(`select count(*) from products where ${VE}`)))
  expect(hoja('Ventas').length - 1).toBe(Number(sql(`select count(*) from sales where ${VE} and created_at >= date_trunc('month', now())`)))
  const col = (h: any[][], n: string) => h[0].indexOf(n)
  const v = hoja('Ventas'); const total = v.slice(1).reduce((a, r) => a + Number(r[col(v, 'Total')]), 0)
  expect(Math.round(total * 100)).toBe(Number(sql(`select sum(total) from sales where ${VE} and created_at >= date_trunc('month', now())`)))
  expect(hoja('Documentos fiscales').length - 1).toBe(Number(sql(`select count(*) from fiscal_documents where ${VE} and created_at >= date_trunc('month', now())`)))
  expect(hoja('Clientes').map((r) => r[0])).toContain('Inversiones Lara')
  // solo datos de este comercio
  expect(JSON.stringify(libro)).not.toMatch(/Almacén Prueba|Ferretería Sur|Tienda Proveedor/)
  await expect(p.locator('.toast').last()).toContainText('Respaldo descargado')
  expect(sql(`select count(*) from audit_log where ${VE} and entity = 'exportacion' and action like 'Descargó el respaldo%'`)).toBe('1')
})

test('Respaldo: el supervisor no ve la opción (el servidor tampoco se la entrega: batería respaldo_test)', async ({ entrar }) => {
  const p = await entrar('e2e.sup')
  if (await p.locator('.nav button:text-is("Configuración")').count()) { await ir(p, 'Configuración'); await expect(p.locator('#respaldo')).toHaveCount(0) }
  else await expect(p.locator('.nav')).not.toContainText('Configuración')
})
