import { test, expect, sql, abrirTurno, agregar, pagar, registrar, cerrarHojas, CLAVE } from './ayuda'

test('Descuento sobre el tope del vendedor: exige la clave de un supervisor', async ({ entrar }) => {
  const p = await entrar('e2e.vend'); await abrirTurno(p)
  await agregar(p, 'H1', 1)
  await p.click('main .chip:text-is("Total final")'); await p.fill('#sdisc', '10'); await p.press('#sdisc', 'Tab')
  await expect(p.locator('main')).toContainText('supera tu tope')
  await p.click('.btn.big:has-text("Cobrar")')
  await expect(p.locator('.sheet')).toContainText('Autorizar descuento sobre tu tope')
  await pagar(p, 'Efectivo $', 10)
  await p.click('.sheet .btn.big:has-text("Registrar venta")')
  await expect(p.locator('.toast').last()).toContainText('debe autorizar')
  await p.fill('#ov-u', 'e2e.sup'); await p.fill('#ov-p', CLAVE)
  const n = await registrar(p)
  expect(n).toBe('BP-000002')
  await cerrarHojas(p)
  expect(sql("select s.total||' '||p.username from sales s join profiles p on p.id = s.discount_auth where s.number='BP-000002'")).toBe('1000 e2e.sup')
})
