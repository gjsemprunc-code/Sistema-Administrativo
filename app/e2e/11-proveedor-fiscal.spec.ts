import { test, expect, sql, abrirTurno, agregar, pagar, registrar, cerrarHojas } from './ayuda'

// Proveedor fiscal real, con el proveedor FALSO de scripts/proveedor_prueba.py (puerto 8799). La base lo llama con pg_net.
const PROV = 'http://localhost:8799'
const modo = (m: string) => fetch(PROV + '/modo', { method: 'POST', body: JSON.stringify({ modo: m }) })
const registro = async (id: string) => ((await (await fetch(PROV + '/registro')).json()) as any[]).filter((x) => x.id === id)
const ultimoDoc = () => sql("select id||'|'||status||'|'||coalesce(folio::text,'')||'|'||coalesce(environment,'')||'|'||coalesce(pdf_url,'') from fiscal_documents where company_id='33333333-3333-4333-8333-333333333333' order by created_at desc limit 1").split('|')

test('Proveedor real: la boleta se envía, vuelve con folio y PDF, y queda marcada como certificación', async ({ entrar }) => {
  await modo('normal')
  const p = await entrar('e2e.prov'); await abrirTurno(p)
  await agregar(p, 'P1', 1)
  await p.click('.cart .btn.big'); await p.waitForSelector('.sheet .pm')
  await pagar(p, 'Efectivo', 1190)
  expect(await registrar(p)).toBe('TP-000001')
  const st = p.locator('.sheet .fiscal-st').first()
  await expect(st).toContainText('Boleta emitida · folio 1')
  await expect(st).toContainText('AMBIENTE DE CERTIFICACIÓN')
  const [id, status, folio, amb, pdf] = ultimoDoc()
  expect([status, folio, amb]).toEqual(['aceptado', '1', 'certificacion'])
  await expect(p.locator('#fd-pdf')).toHaveAttribute('href', pdf)
  expect(pdf).toBe(`https://proveedor-prueba.invalid/pdf/${id}.pdf`)
  // el proveedor recibió el documento una sola vez, con la clave de la cuenta y el ambiente
  expect(await registro(id)).toEqual([{ id, tipo: 'boleta', clave_ok: true, ambiente: 'certificacion', modo: 'normal' }])
  await cerrarHojas(p)
})

test('Proveedor caído: la venta queda emitiéndose y al volver se emite una sola vez', async ({ entrar }) => {
  await modo('caida')
  const p = await entrar('e2e.prov'); await abrirTurno(p)
  await agregar(p, 'P1', 1)
  await p.click('.cart .btn.big'); await p.waitForSelector('.sheet .pm')
  await pagar(p, 'Efectivo', 1190)
  await p.click('.sheet .btn.big:has-text("Registrar venta")')
  const st = p.locator('.sheet .fiscal-st').first()
  await expect(st).toContainText('Emitiendo boleta')
  await expect(st).toContainText('El proveedor no responde (503)', { timeout: 30_000 })
  const [id] = ultimoDoc()
  await modo('normal')
  await st.locator('button:has-text("Reintentar ahora")').click()
  await expect(st).toContainText('Boleta emitida · folio 2', { timeout: 30_000 })
  const r = await registro(id)
  expect(r.filter((x) => x.modo === 'normal')).toHaveLength(1)     // aceptado una sola vez
  expect(r.length).toBeGreaterThanOrEqual(2)
  expect(sql("select count(*) from fiscal_documents where company_id='33333333-3333-4333-8333-333333333333' and status='aceptado'")).toBe('2')
  await cerrarHojas(p)
})
