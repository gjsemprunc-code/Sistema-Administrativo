import { test, expect, sql, abrirTurno, agregar, pagar, cerrarHojas } from './ayuda'

test('Venta sin internet: se guarda en el equipo y al reconectar queda una sola vez', async ({ entrar }) => {
  const p = await entrar('e2e.vend'); await abrirTurno(p)
  const antes = Number(sql("select count(*) from sales where company_id='11111111-1111-4111-8111-111111111111'"))
  await p.waitForTimeout(1500)                          // catálogo guardado en el equipo
  await p.context().setOffline(true)
  await expect(p.locator('.topbar')).toContainText(/Sin internet|Sin conexi/i)
  await agregar(p, 'A1', 1)
  await p.click('.cart .btn.big'); await p.waitForSelector('.sheet .pm')
  await pagar(p, 'Efectivo $', 10)
  await p.click('.sheet .btn.big:has-text("Registrar venta")')
  await expect(p.locator('body')).toContainText(/sincroniz|pendiente|sin conexi/i)
  await cerrarHojas(p)
  await p.context().setOffline(false)
  await expect.poll(() => Number(sql("select count(*) from sales where company_id='11111111-1111-4111-8111-111111111111'")), { timeout: 60_000 }).toBe(antes + 1)
  await p.waitForTimeout(5000)                          // un segundo intento no debe duplicarla
  expect(Number(sql("select count(*) from sales where company_id='11111111-1111-4111-8111-111111111111'"))).toBe(antes + 1)
  expect(sql("select count(*) from sales s join sale_items i on i.sale_id = s.id join products p on p.id = i.product_id where p.code='A1' and s.company_id='11111111-1111-4111-8111-111111111111'")).toBe('1')
})
