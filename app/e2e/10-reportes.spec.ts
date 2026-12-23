import { test, expect, sql, ir } from './ayuda'

test('Reportes: documentos fiscales y ventas cuadran con la base', async ({ entrar }) => {
  const p = await entrar('e2e.admin'); await ir(p, 'Reportes')
  await p.click('.chip:text-is("Documentos fiscales")')
  await expect(p.locator('.inv-doc')).toContainText('Inversiones Lara')
  // una fila por documento
  const VE = "company_id='11111111-1111-4111-8111-111111111111'"
  await expect(p.locator('.inv-doc tbody tr:not(:has-text("Total"))')).toHaveCount(Number(sql(`select count(*) from fiscal_documents where ${VE}`)))
  // total del reporte = suma de los documentos (las notas de crédito restan), con el monto de su venta o devolución
  const neto = Number(sql(`select sum(case when f.doc_type = 'nota_credito' then -1 else 1 end * coalesce(n.total, s.total)) from fiscal_documents f left join sales s on s.id = f.sale_id left join credit_notes n on n.id = f.credit_note_id where f.${VE}`))
  await expect(p.locator('.inv-doc tbody tr:has-text("Total")')).toContainText('$' + (neto / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  await expect(p.locator('.inv-doc')).toContainText('Inversiones Lara')
  await expect(p.locator('.inv-doc')).toContainText('Nota de crédito')
})
