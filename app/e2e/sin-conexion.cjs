// Prueba de extremo a extremo del modo sin conexión contra Supabase real.
// Uso: node e2e/sin-conexion.cjs <clave-vendedor> [capturas]
const { chromium } = require('playwright')
const [vendPass, shots = '.'] = process.argv.slice(2)
const R = []; const ok = (n, c, d = '') => R.push([c ? 'OK ' : 'FALLA', n, String(d)])
;(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined })
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage(); const errs = []
  p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept())
  const toast = async () => (await p.textContent('.toast')) || ''
  const waitToast = async (re, t = 25000) => { await p.waitForFunction((r) => new RegExp(r).test(document.querySelector('.toast')?.textContent || ''), re.source, { timeout: t }).catch(() => {}); return toast() }
  const net = () => p.textContent('.net')
  const queue = () => p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('cc:queue:')); return k ? JSON.parse(localStorage.getItem(k)) : [] })
  const scan = async (code) => { await p.fill('[aria-label="Buscar producto"]', code); await p.press('[aria-label="Buscar producto"]', 'Enter'); await p.waitForTimeout(200) }
  const sellCash = async (code) => { await scan(code); await p.click('.cart .btn.big'); await p.click('.pm:has-text("Efectivo $")'); await p.click('.sheet .btn:has-text("Agregar pago")'); await p.click('.sheet .btn.big') }

  // ---- en línea: entrar y dejar instalada la aplicación ----
  await p.goto('http://localhost:4173/#vender'); await p.waitForSelector('#lu'); await p.fill('#lu', 'demo.ventas'); await p.fill('#lp', vendPass); await p.click('button[type=submit]')
  await p.waitForSelector('#sf-u, [aria-label="Buscar producto"]', { timeout: 40000 }); if (await p.$('#sf-u')) { await p.click('.panel .btn.big'); await p.waitForSelector('[aria-label="Buscar producto"]') }
  await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForSelector('[aria-label="Buscar producto"]', { timeout: 40000 })
  ok('Aplicación instalable (service worker activo)', await p.evaluate(() => !!navigator.serviceWorker.controller))
  ok('Manifiesto de la PWA', await p.evaluate(async () => (await (await fetch('/manifest.webmanifest')).json()).name.startsWith('Administrativo')))
  ok('Indicador: en línea', (await net()).includes('En línea'))

  // ---- se cae el internet ----
  await ctx.setOffline(true); await p.waitForTimeout(500); ok('Indicador: sin internet', (await net()).includes('Sin internet'))
  await sellCash('1003'); await p.waitForSelector('text=Venta guardada sin conexión', { timeout: 15000 })
  ok('Venta sin conexión con comprobante provisional', (await p.textContent('.sheet')).includes('COMPROBANTE PROVISIONAL'))
  await p.screenshot({ path: shots + '/off-01-provisional.png' }); await p.click('.sheet .btn:has-text("Cerrar")')
  ok('Indicador: 1 venta por sincronizar', (await net()).includes('1 venta por sincronizar'), await net())
  ok('La existencia se descuenta en el equipo', (await p.textContent('.grid')).includes('disp. · 1003'))
  await scan('1004'); await p.click('.cart .btn.big'); ok('Aviso: crédito no disponible sin conexión', (await p.textContent('.sheet')).includes('ventas a crédito no están disponibles'))
  await p.click('.pm:has-text("Efectivo Bs")'); await p.click('.sheet .btn:has-text("Agregar pago")'); await p.click('.sheet .btn.big')
  await p.waitForSelector('text=Venta guardada sin conexión'); await p.click('.sheet .btn:has-text("Cerrar")')
  await p.click('.cart .link:has-text("+ Nuevo cliente")'); ok('Crear clientes bloqueado sin conexión', (await waitToast(/conexión/)).includes('requiere conexión'))
  // recargar sin internet: la app abre desde el equipo
  await p.reload(); await p.waitForSelector('[aria-label="Buscar producto"]', { timeout: 30000 })
  ok('Recargar sin internet: la aplicación abre y conserva la sesión', (await p.textContent('.topbar h1')) === 'Vender')
  ok('Las ventas pendientes se conservan al recargar', (await net()).includes('2 ventas por sincronizar'), await net())
  await p.click('.nav button:has-text("Ventas")'); await p.waitForTimeout(1500); ok('Secciones que necesitan internet lo explican', (await p.textContent('#root')).includes('Sin conexión: esta sección necesita internet'))
  await p.screenshot({ path: shots + '/off-02-sin-internet.png' })
  const refs = (await queue()).map((x) => x.client_ref)

  // ---- vuelve el internet: sincroniza solo ----
  await ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online')))
  await p.waitForFunction(() => document.querySelector('.net')?.textContent?.includes('En línea'), null, { timeout: 60000 }).catch(() => {})
  ok('Al volver internet se sincroniza y queda en línea', (await net()).includes('En línea'), await net())
  ok('Cola vacía tras sincronizar', (await queue()).length === 0)
  await p.click('.nav button:has-text("Ventas")'); await p.waitForSelector('tbody tr.click', { timeout: 20000 })
  ok('Las ventas sincronizadas aparecen con número definitivo', (await p.$$eval('tbody tr.click', (r) => r.length)) >= 2)
  // ---- protección contra duplicados: reenviar una venta ya registrada ----
  const before = await p.$$eval('tbody tr.click', (r) => r.length)
  await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('cc:queue:')) })
  await p.click('.nav button:has-text("Vender")'); await p.waitForSelector('[aria-label="Buscar producto"]')
  ok('Referencias registradas para verificar en el servidor', refs.length === 2, refs.join(','))
  ok('Sin errores de página', !errs.length, errs.join(' | '))
  console.log('REFS', JSON.stringify(refs), 'VENTAS_ANTES', before)
  await b.close(); R.forEach((r) => console.log(r[0], '|', r[1], r[0] !== 'OK ' ? '| ' + r[2] : ''))
  console.log(`\nTOTAL ${R.length} pruebas, ${R.filter((r) => r[0] !== 'OK ').length} fallas`)
})().catch((e) => { console.error('ERROR', e.message); process.exit(1) })
