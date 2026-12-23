import { test, expect, sql, ir } from './ayuda'

test('Reportes: documentos fiscales y ventas cuadran con la base', async ({ entrar }) => {
  const p = await entrar('e2e.admin'); await ir(p, 'Reportes')
  await p.click('.chip:text-is("Documentos fiscales")')
  await expect(p.locator('.inv-doc')).toContainText('Inversiones Lara')
  // una fila por documento, y el total del reporte = ventas menos notas de crédito
  const VE = "company_id='11111111-1111-4111-8111-111111111111'"
  await expect(p.locator('.inv-doc tbody tr:not(:has-text("Total"))')).toHaveCount(Number(sql(`select count(*) from fiscal_documents where ${VE}`)))
  const neto = Number(sql(`select (select sum(total) from sales where ${VE}) - (select coalesce(sum(total),0) from credit_notes where ${VE})`))
  await expect(p.locator('.inv-doc tbody tr:has-text("Total")')).toContainText('$' + (neto / 100).toFixed(2))
  await expect(p.locator('.inv-doc')).toContainText('Inversiones Lara')
  await expect(p.locator('.inv-doc')).toContainText('Nota de crédito')
})

test('Ningún recorrido dejó errores registrados por el monitoreo', async () => {
  expect(sql('select count(*) from client_errors')).toBe('0')
})
