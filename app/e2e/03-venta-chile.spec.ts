import { test, expect, sql, abrirTurno, agregar, pagar, registrar, cerrarHojas } from './ayuda'

test('Venta en Chile: boleta electrónica con folio y precios con IVA incluido', async ({ entrar }) => {
  const p = await entrar('e2e.cl'); await abrirTurno(p)
  await agregar(p, 'P1', 2)
  await expect(p.locator('.cart')).toContainText('2.380')
  await p.click('.cart .btn.big'); await p.waitForSelector('.sheet .pm')
  await pagar(p, 'Efectivo', 2380)
  const n = await registrar(p)
  expect(n).toBe('AP-000001')
  await expect(p.locator('.sheet .fiscal-st').first()).toContainText(/Boleta emitida · folio 1/)
  await expect(p.locator('.sheet .inv-doc')).not.toContainText(/\bBs\b|IGTF|BCV/)
  await cerrarHojas(p)
  expect(sql("select total||' '||doc_type from sales where number='AP-000001'")).toBe('238000 boleta')
})
