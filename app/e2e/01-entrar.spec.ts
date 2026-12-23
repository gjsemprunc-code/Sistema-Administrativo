import { test, expect } from './ayuda'

test('Clave equivocada: no entra y avisa', async ({ page }) => {
  await page.goto('/'); await page.fill('#lu', 'e2e.vend'); await page.fill('#lp', 'mala-clave'); await page.click('button[type=submit]')
  await expect(page.locator('body')).toContainText(/incorrect/i); await expect(page.locator('.nav')).toHaveCount(0)
})

test('Cada rol ve solo sus secciones', async ({ entrar }) => {
  const a = await entrar('e2e.admin')
  const adm = await a.locator('.nav button').allTextContents()
  expect(adm).toEqual(expect.arrayContaining(['Inicio', 'Vender', 'Ventas', 'Caja y turnos', 'Inventario', 'Compras', 'Gastos', 'Clientes', 'Reportes', 'Usuarios', 'Configuración', 'Mi cuenta']))
  const v = await entrar('e2e.vend')
  const ven = await v.locator('.nav button').allTextContents()
  expect(ven).toContain('Vender')
  for (const s of ['Reportes', 'Configuración', 'Usuarios', 'Compras', 'Gastos']) expect(ven).not.toContain(s)
})
