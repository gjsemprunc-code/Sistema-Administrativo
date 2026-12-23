import { test, expect, sql, ir } from './ayuda'

test('Cierre de turno: si la caja no cuadra exige una explicación', async ({ entrar }) => {
  const p = await entrar('e2e.vend'); await ir(p, 'Caja y turnos')
  await p.fill('input[aria-label="Billetes de $1"]', '1')
  await expect(p.locator('#cz-n')).toBeVisible()
  await p.click('button.big:has-text("Cerrar turno")')
  await expect(p.locator('.toast').last()).toContainText('explica la diferencia')
  await p.fill('#cz-n', 'Faltó contar el vuelto')
  await p.click('button.big:has-text("Cerrar turno")')
  await expect(p.locator('.toast').last()).toContainText(/Turno cerrado/)
  expect(sql("select status from shifts s join profiles p on p.id = s.user_id where p.username='e2e.vend'")).toBe('cerrado')
})
