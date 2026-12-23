import { test, expect, sql, abrirTurno, agregar, pagar, registrar, cerrarHojas } from './ayuda'

test('Venta en Venezuela: factura emitida, la ventana de cobro se cierra y baja el stock', async ({ entrar }) => {
  const p = await entrar('e2e.vend'); await abrirTurno(p)
  await agregar(p, 'H1', 2)
  await expect(p.locator('.cart')).toContainText('23.20')
  await p.click('.cart .btn.big'); await p.waitForSelector('.sheet .pm')
  await pagar(p, 'Efectivo $', 30)
  const n = await registrar(p)
  expect(n).toBe('BP-000001')
  await expect(p.locator('.sheet .fiscal-st').first()).toContainText('Factura emitida')
  await expect(p.locator('.sheet .inv-doc')).toContainText(/Bs/)
  await cerrarHojas(p)
  await expect(p.locator('.sheet')).toHaveCount(0)           // caso del «Registrando…» que no se cerraba
  await expect(p.locator('main')).toContainText('Escanea o toca un producto')
  expect(sql("select total||' '||doc_type from sales where number='BP-000001'")).toBe('2320 factura')
  expect(sql("select stock::int from products where code='H1' and company_id='11111111-1111-4111-8111-111111111111'")).toBe('48')
})
