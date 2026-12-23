import { test, expect, sql, ir, abrirTurno } from './ayuda'

test('Devolución parcial: nota de crédito emitida y el stock vuelve', async ({ entrar }) => {
  const p = await entrar('e2e.admin'); await abrirTurno(p)        // el efectivo se devuelve desde un turno abierto
  await ir(p, 'Ventas')
  await p.click('tbody tr:has-text("BP-000001")'); await expect(p.locator('.sheet .inv-doc')).toBeVisible()
  await p.click('.sheet .btn:has-text("Devolución o nota de crédito")')
  await p.fill('[aria-label^="Devolver Harina"]', '1')
  await p.click('.btn.big:has-text("Emitir nota de crédito")')
  await expect(p.locator('.toast').last()).toContainText(/Nota de crédito/)
  // la nota de crédito la emite la tarea programada (cada minuto): aquí se corre esa misma tarea para no esperar el reloj
  await expect.poll(() => { sql("select public.fiscal_process(100)"); return sql("select status from fiscal_documents where doc_type='nota_credito' and company_id='11111111-1111-4111-8111-111111111111'") }, { timeout: 30_000 }).toBe('aceptado')
  expect(sql("select total from credit_notes where company_id='11111111-1111-4111-8111-111111111111'")).toBe('1160')
  expect(sql("select stock::int from products where code='H1' and company_id='11111111-1111-4111-8111-111111111111'")).toBe('48')
})
