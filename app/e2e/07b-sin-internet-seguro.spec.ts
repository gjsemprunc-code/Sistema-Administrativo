import { test, expect, sql, abrirTurno, agregar, pagar, cerrarHojas } from './ayuda'
import type { Page } from '@playwright/test'

// Ventas sin conexión en IndexedDB: sobreviven a recargar la página, no se pierden en silencio si el equipo no puede
// guardarlas, y las colas de la versión anterior (localStorage) se migran y se envían una sola vez.
const VE = "company_id='11111111-1111-4111-8111-111111111111'"
const ventas = () => Number(sql(`select count(*) from sales where ${VE}`))
const enEquipo = (p: Page) => p.evaluate(() => new Promise<number>((res) => { const r = indexedDB.open('cajaclara'); r.onsuccess = () => { const q = r.result.transaction('ventas').objectStore('ventas').count(); q.onsuccess = () => res(q.result) } }))
const sinServidor = (p: Page) => p.route('**/rest/v1/rpc/register_sale', (r) => r.abort('internetdisconnected'))
async function vender(p: Page) {
  await agregar(p, 'A1', 1)
  await p.click('.cart .btn.big'); await p.waitForSelector('.sheet .pm')
  await pagar(p, 'Efectivo $', 10)
  await p.click('.sheet .btn.big:has-text("Registrar venta")')
}

test('La venta guardada sin conexión sobrevive a recargar la página y luego se envía una vez', async ({ entrar }) => {
  const p = await entrar('e2e.vend'); await abrirTurno(p); const antes = ventas()
  await sinServidor(p); await vender(p)
  await expect(p.locator('body')).toContainText(/guardada en el equipo/i)
  await cerrarHojas(p)
  expect(await enEquipo(p)).toBe(1)
  await p.reload(); await p.waitForSelector('.nav')
  expect(await enEquipo(p)).toBe(1)                         // sigue en el equipo después de recargar
  expect(ventas()).toBe(antes)
  await p.unroute('**/rest/v1/rpc/register_sale'); await p.reload(); await p.waitForSelector('.nav')
  await expect.poll(ventas, { timeout: 60_000 }).toBe(antes + 1)
  await expect.poll(() => enEquipo(p)).toBe(0)
  await p.waitForTimeout(3000); expect(ventas()).toBe(antes + 1)
})

test('Si el equipo no puede guardar la venta, avisa y no la da por registrada', async ({ entrar }) => {
  const p = await entrar('e2e.vend'); await abrirTurno(p); const antes = ventas()
  await p.evaluate(() => { const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, v: any, k?: any) { if (this.name === 'ventas') throw new DOMException('lleno', 'QuotaExceededError'); return put.call(this, v, k) } })
  await sinServidor(p); await vender(p)
  await expect(p.locator('#pay-err')).toContainText('No se pudo guardar la venta en este equipo')
  await expect(p.locator('#pay-err')).toContainText('no entregues la mercadería')
  await expect(p.locator('body')).not.toContainText(/guardada en el equipo/i)
  await cerrarHojas(p)
  await expect(p.locator('.cart')).toContainText('Arroz')                   // el carrito queda intacto
  expect(await enEquipo(p)).toBe(0); expect(ventas()).toBe(antes)
})

test('Una cola de 200 ventas de la versión anterior se migra y se envía, cada venta una sola vez', async ({ entrar }) => {
  test.setTimeout(240_000)
  const p = await entrar('e2e.vend'); await abrirTurno(p); const antes = ventas()
  const uid = sql("select id from profiles where username='e2e.vend'"), a1 = sql(`select id from products where code='A1' and ${VE}`)
  sql(`update product_stock set qty = qty + 500 where product_id = '${a1}'`)
  await p.evaluate(({ uid, a1 }) => {
    const mk = (i: number) => { const ref = crypto.randomUUID(); const at = new Date(Date.now() - (300 - i) * 1000).toISOString()
      return { client_ref: ref, created_at: at, payload: { client_ref: ref, created_at: at, rate: 100, price_list: 'detal', sale_discount: 0, doc_type: 'nota', change_currency: 'USD', items: [{ product_id: a1, qty: 1, discount: 0 }], payments: [{ method: 'usd', amount_native: 6 }] },
        preview: { customer: null, items: [], sub: 600, iva: 0, total: 600, desc: 0, igtf: 0, change: 0, changeCur: 'USD', rate: 100, pays: [] } } }
    const l = Array.from({ length: 200 }, (_, i) => mk(i))
    localStorage.setItem('cc:queue:' + uid, JSON.stringify(l)); localStorage.setItem('cc:dup:' + uid, l[0].client_ref)
  }, { uid, a1 })
  await p.reload(); await p.waitForSelector('.nav')
  await expect.poll(() => p.evaluate((uid) => localStorage.getItem('cc:queue:' + uid), uid)).toBeNull()   // migrada
  await expect.poll(ventas, { timeout: 200_000, intervals: [2000] }).toBe(antes + 200)
  await expect.poll(() => enEquipo(p)).toBe(0)
  await p.reload(); await p.waitForSelector('.nav'); await p.waitForTimeout(3000)
  expect(ventas()).toBe(antes + 200)
  const ref = await p.evaluate((uid) => localStorage.getItem('cc:dup:' + uid), uid)
  expect(sql(`select count(*) from sales where client_ref = '${ref}'`)).toBe('1')
})

test('Dos pestañas venden sin conexión a la vez: ninguna pisa la venta de la otra', async ({ entrar }) => {
  const p = await entrar('e2e.vend'); await abrirTurno(p); const antes = ventas()
  const q = await p.context().newPage(); q.on('pageerror', (e) => { throw e }); await q.goto('/'); await q.waitForSelector('.nav')
  await sinServidor(p); await sinServidor(q)
  await vender(p); await expect(p.locator('body')).toContainText(/guardada en el equipo/i); await cerrarHojas(p)
  await vender(q); await expect(q.locator('body')).toContainText(/guardada en el equipo/i); await cerrarHojas(q)
  expect(await enEquipo(p)).toBe(2)
  await expect(p.locator('.topbar')).toContainText('2')                     // la otra pestaña también ve las dos pendientes
  await p.unroute('**/rest/v1/rpc/register_sale'); await q.unroute('**/rest/v1/rpc/register_sale')
  await p.reload(); await q.reload()
  await expect.poll(ventas, { timeout: 60_000 }).toBe(antes + 2)
  await p.waitForTimeout(3000); expect(ventas()).toBe(antes + 2); expect(await enEquipo(p)).toBe(0)
})
