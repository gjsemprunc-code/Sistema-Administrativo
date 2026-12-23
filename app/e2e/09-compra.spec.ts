import { test, expect, sql, ir } from './ayuda'

test('Compra: sube la existencia y actualiza el costo', async ({ entrar }) => {
  const p = await entrar('e2e.admin'); await ir(p, 'Compras')
  const antes = Number(sql("select stock from products where code='A1' and company_id='11111111-1111-4111-8111-111111111111'"))
  await p.click('.btn:has-text("+ Proveedor")'); await p.fill('#ns-n', 'Distribuidora Andes'); await p.fill('#ns-r', 'J-29876543-1')
  await p.click('.sheet .btn.big'); await expect(p.locator('.toast').last()).toContainText(/guardado/i)
  await p.click('.btn:has-text("+ Registrar compra")'); await p.selectOption('#pu-s', { label: 'Distribuidora Andes' }); await p.fill('#pu-d', 'F-001')
  const v = await p.locator('#pl-p option', { hasText: 'Arroz' }).getAttribute('value'); await p.selectOption('#pl-p', v!)
  await p.fill('#pl-q', '10'); await p.fill('#pl-c', '3.50'); await p.click('.btn:has-text("Agregar a la compra")')
  await expect(p.locator('.sheet')).toContainText('35.00')
  await p.click('.sheet .btn.big:has-text("Guardar compra")')
  await expect(p.locator('.toast').last()).toContainText(/Compra .* guardada/)
  expect(sql("select stock::int||' '||cost from products where code='A1' and company_id='11111111-1111-4111-8111-111111111111'")).toBe(`${antes + 10} 350`)
})
