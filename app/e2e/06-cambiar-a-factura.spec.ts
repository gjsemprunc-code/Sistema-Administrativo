import { test, expect, sql, ir } from './ayuda'

test('Venezuela: la vendedora cambia su venta a factura con un cliente nuevo', async ({ entrar }) => {
  const p = await entrar('e2e.vend'); await ir(p, 'Ventas')
  await p.click('tr.click:has-text("BP-000002")'); await expect(p.locator('#chg')).toBeVisible()
  await p.click('#chg')
  await p.fill('#cfq', 'Inversiones Lara'); await p.click('button:has-text("Crear cliente «Inversiones Lara»")')
  await p.fill('#nk-d', 'J-30123456-7'); await p.click('button:has-text("Guardar y facturar a este cliente")')
  await expect(p.locator('.sheet[aria-label^="Cambiar a factura"]')).toContainText('J-30123456-7')
  await p.click('#cf-ok')
  await expect(p.locator('.sheet .fiscal-st').first()).toContainText('Factura emitida')
  await expect(p.locator('.sheet[aria-label^="Cambiar a factura"]')).toHaveCount(0)
  await expect(p.locator('.sheet[aria-label^="Documento"]')).toContainText('Inversiones Lara')
  await expect(p.locator('#chg')).toHaveCount(0)
  expect(sql("select s.total||' '||k.name from sales s join customers k on k.id = s.customer_id where s.number='BP-000002'")).toBe('1000 Inversiones Lara')
})

test('Chile: boleta a factura completando giro y dirección del cliente', async ({ entrar }) => {
  const p = await entrar('e2e.cl'); await ir(p, 'Ventas')
  await p.click('tr.click:has-text("AP-000001")'); await p.click('#chg')
  await p.fill('#cfq', 'Ferre'); await p.click('.blist button:has-text("Ferretería Sur")')
  await expect(p.locator('#cf-fill')).toBeVisible()
  await p.click('#cf-ok'); await expect(p.locator('#cf-err')).toContainText('giro')
  await p.fill('#cf-g', 'Ferretería'); await p.fill('#cf-a', 'Calle 3 #10'); await p.click('#cf-ok')
  await expect(p.locator('.sheet .fiscal-st').first()).toContainText(/Factura emitida · folio 1/)
  await expect(p.locator('.sheet')).toContainText(/Boleta folio 1 · anulada/)
  expect(sql("select giro||' | '||address from customers where name='Ferretería Sur'")).toBe('Ferretería | Calle 3 #10')
})
