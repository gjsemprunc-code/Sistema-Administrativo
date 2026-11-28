// Una venta guardada sin conexión que el servidor rechaza (sin existencia) pasa a "con problema": no se pierde ni bloquea la cola.
// Uso: node e2e/sin-conexion-rechazo.cjs <clave-vendedor> [capturas]
const { chromium } = require('playwright')
const [vendPass, shots = '.'] = process.argv.slice(2); const R = []; const ok = (n, c, d = '') => R.push([c ? 'OK ' : 'FALLA', n, String(d)])
;(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined }); const ctx = await b.newContext(); const p = await ctx.newPage()
  p.on('dialog', (d) => d.accept())
  await p.goto('http://localhost:4173/#vender'); await p.fill('#lu', 'demo.ventas'); await p.fill('#lp', vendPass); await p.click('button[type=submit]'); await p.waitForSelector('[aria-label="Buscar producto"]', { timeout: 40000 })
  const pid = await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('cc:cache:pos:')); return JSON.parse(localStorage.getItem(k)).data.products.find((x) => x.code === '1001').id })
  // dos ventas en cola: una imposible (99999 unidades) y una válida detrás de ella
  await p.evaluate(({ pid }) => { const uid = Object.keys(localStorage).find((x) => x.startsWith('cc:cache:pos:')).split(':')[3]
    const mk = (qty, amt) => ({ client_ref: crypto.randomUUID(), created_at: new Date().toISOString(), payload: { client_ref: crypto.randomUUID(), rate: null, created_at: new Date().toISOString(), items: [{ product_id: pid, qty, discount: 0 }], payments: [{ method: 'usd', amount_native: amt }] },
      preview: { customer: null, items: [{ name: 'Destornillador plano', qty, price: 320, taxable: true }], sub: 0, iva: 0, total: 371 * qty, desc: 0, igtf: 0, change: 0, changeCur: 'USD', rate: 250.5, pays: [] } })
    const a = mk(99999, 999999), v = mk(1, 10); a.payload.client_ref = a.client_ref; v.payload.client_ref = v.client_ref; delete a.payload.rate; delete v.payload.rate
    localStorage.setItem('cc:queue:' + uid, JSON.stringify([a, v])) }, { pid })
  await p.reload(); await p.waitForSelector('[aria-label="Buscar producto"]', { timeout: 40000 })
  await p.waitForFunction(() => /con problema/.test(document.querySelector('.net')?.textContent || '') && /En línea/.test(document.querySelector('.net')?.textContent || ''), null, { timeout: 60000 }).catch(() => {})
  const st = await p.textContent('.net'); ok('La venta rechazada pasa a "con problema"', st.includes('1 con problema'), st)
  ok('La venta válida detrás de ella sí se sincronizó', !st.includes('por sincronizar') && st.includes('En línea'), st)
  await p.click('.net'); await p.waitForSelector('.sheet'); ok('Se muestra el motivo del rechazo', (await p.textContent('.sheet')).includes('Solo hay'), (await p.textContent('.sheet')).slice(0, 200))
  await p.screenshot({ path: shots + '/off-03-rechazo.png' })
  await p.click('.sheet button:has-text("Descartar")'); await p.waitForTimeout(500); ok('Descartar (con confirmación) la quita de la lista', !(await p.textContent('.net')).includes('con problema'))
  await b.close(); R.forEach((r) => console.log(r[0], '|', r[1], r[0] !== 'OK ' ? '| ' + r[2] : '')); console.log(`\nTOTAL ${R.length} pruebas, ${R.filter((r) => r[0] !== 'OK ').length} fallas`)
})().catch((e) => { console.error('ERROR', e.message); process.exit(1) })
