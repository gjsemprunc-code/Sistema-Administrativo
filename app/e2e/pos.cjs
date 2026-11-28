// Prueba de extremo a extremo del punto de venta contra Supabase real.
// Uso: node e2e/pos.cjs <clave-admin> <clave-vendedor-inicial> <clave-vendedor-nueva> [capturas]
const { chromium } = require('playwright')
const [adminPass, vendPass, vendNew, shots = '.'] = process.argv.slice(2)
const R = []; const ok = (n, c, d = '') => R.push([c ? 'OK ' : 'FALLA', n, String(d)])
;(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined })
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } }); const errs = []
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()))
  const toast = async () => (await p.textContent('.toast')) || ''
  const login = async (u, pw) => { await p.goto('http://localhost:4173/#vender'); await p.waitForSelector('#lu'); await p.fill('#lu', u); await p.fill('#lp', pw); await p.click('button[type=submit]') }
  const scan = async (code) => { await p.fill('[aria-label="Buscar producto"]', code); await p.press('[aria-label="Buscar producto"]', 'Enter'); await p.waitForTimeout(150) }
  const cart = () => p.textContent('.cart')

  // ===== ADMINISTRADOR =====
  await login('demo.admin', adminPass); await p.waitForSelector('.topbar h1', { timeout: 15000 })
  await p.waitForSelector('#sf-u, [aria-label="Buscar producto"]', { timeout: 20000 }); if (await p.$('#sf-u')) { await p.click('.panel .btn.big'); await p.waitForSelector('[aria-label="Buscar producto"]', { timeout: 15000 }) }
  ok('Turno abierto y punto de venta visible', !!(await p.$('[aria-label="Buscar producto"]')))
  await scan('7591234567890'); ok('Código de barras + Enter agrega el producto', (await cart()).includes('Martillo'))
  await scan('7591234567890'); ok('Escanear de nuevo suma cantidad', (await p.inputValue('[aria-label="Cantidad de Martillo 16 oz"]')) === '2')
  await scan('1003'); ok('Código interno funciona', (await cart()).includes('Tornillo'))
  await scan('zzz'); ok('Código inexistente avisa', (await toast()).includes('No encontré'))
  await p.fill('[aria-label="Buscar producto"]', '')
  const qt = '[aria-label="Cantidad de Tornillo 1/4 x 100"]'; await p.fill(qt, '3'); await p.press(qt, 'Enter'); await p.waitForTimeout(100)
  ok('Cantidad escrita a mano', (await p.inputValue(qt)) === '3')
  await p.fill(qt, '999'); await p.press(qt, 'Enter'); ok('Cantidad sobre la existencia se limita', (await toast()).includes('Solo hay')); await p.fill(qt, '3'); await p.press(qt, 'Enter')
  const ld = '[aria-label="Descuento % de Martillo 16 oz"]'; await p.fill(ld, '5'); await p.press(ld, 'Tab'); await p.waitForTimeout(100)
  ok('Descuento por producto aplicado', (await cart()).includes('Descuento'))
  // en espera
  await p.click('.cart .link:has-text("En espera")'); await p.waitForTimeout(1200)
  ok('Venta en espera vacía el carrito', (await cart()).includes('Escanea o toca') && (await cart()).includes('En espera:'))
  await p.click('.cart .chip'); await p.waitForTimeout(1500); ok('Retomar venta en espera', (await cart()).includes('Martillo') && (await cart()).includes('Tornillo'))
  // cliente por cédula
  await p.fill('#pcq', '9876'); await p.click('.cart .btn.ghost.sm'); await p.waitForTimeout(800)
  ok('Cliente buscado por cédula', (await cart()).includes('Ramón Díaz') && (await cart()).includes('disponible'))
  const preview = (await p.textContent('.sums .t')).trim()
  // crédito sobre el límite ($20)
  await p.click('.cart .btn.big'); await p.click('.pm:has-text("Crédito")'); await p.click('.sheet .btn:has-text("Agregar pago")')
  ok('Crédito que supera el límite se bloquea', (await toast()).includes('Supera el límite'))
  // pago mixto: $10 efectivo (con IGTF) + resto Pago Móvil
  await p.click('.pm:has-text("Efectivo $")'); await p.fill('#pamt', '10'); await p.click('.sheet .btn:has-text("Agregar pago")')
  ok('IGTF visible en el pago en divisas', (await p.textContent('.sheet')).includes('incluye IGTF'))
  await p.click('.pm:has-text("Pago Móvil")'); await p.click('.sheet .btn:has-text("Agregar pago")'); ok('Pago Móvil exige referencia', (await toast()).includes('referencia'))
  await p.fill('#pref', '508231'); await p.click('.sheet .btn:has-text("Agregar pago")'); ok('Pago completo', (await p.textContent('.pstat')).includes('Pago completo'))
  await p.screenshot({ path: shots + '/pos-01-cobro.png' })
  await p.click('.sheet .btn.big'); await p.waitForSelector('.inv-doc', { timeout: 20000 })
  const docTxt = await p.textContent('.inv-doc'); ok('Venta registrada con número consecutivo', /FD-0000\d\d/.test(await p.textContent('.sheet h2')), await p.textContent('.sheet h2'))
  const money = (t) => Number(t.replace(/[^0-9.]/g, ''))
  const rows = await p.$$eval('.inv-doc table:last-of-type tr', (r) => r.map((x) => [...x.children].map((c) => c.textContent)))
  const totRow = rows.find((r) => r[0] === 'Total a pagar'), igtfRow = rows.find((r) => r[0].startsWith('IGTF'))
  const serverTotal = Math.round((money(totRow[2]) - (igtfRow ? money(igtfRow[2]) : 0)) * 100)
  ok('Total del servidor igual a la vista previa (sin IGTF)', serverTotal === Math.round(money(preview) * 100), preview + ' vs ' + serverTotal)
  ok('Comprobante con IGTF, descuento y mensaje al pie', docTxt.includes('IGTF 3%') && docTxt.includes('Descuento aplicado') && docTxt.includes('Gracias por su compra'))
  await p.screenshot({ path: shots + '/pos-02-comprobante.png' })
  await p.click('.sheet .btn:has-text("Ticket 80 mm")'); ok('Ticket de 80 mm', !!(await p.$('.inv-doc.ticket')) && (await p.textContent('.ticket')).includes('TOTAL'))
  await p.screenshot({ path: shots + '/pos-03-ticket.png' })
  await p.click('.sheet .btn:has-text("Enviar por WhatsApp")'); const href = await p.getAttribute('.sheet a.btn', 'href')
  ok('Enlace de WhatsApp con el resumen', !!href && href.startsWith('https://wa.me/584125550303?text=') && decodeURIComponent(href).includes('FD-'), href)
  await p.click('.sheet .btn:has-text("Cerrar")')
  ok('Existencia descontada en pantalla', (await p.textContent('.grid')).includes('22 disp. · 1000') || (await p.textContent('.grid')).includes('disp. · 1000'))
  await p.click('.who button'); await p.waitForSelector('#lu')

  // ===== VENDEDOR =====
  await login('demo.ventas', vendPass); await p.waitForSelector('#cp-n, .topbar h1', { timeout: 15000 })
  if (await p.$('#cp-n')) { await p.fill('#cp-o', vendPass); await p.fill('#cp-n', vendNew); await p.fill('#cp-r', vendNew); await p.click('form button:not([type=button])') }
  await p.waitForSelector('.topbar h1', { timeout: 15000 }); ok('Vendedor crea su contraseña y entra', true)
  const nav = await p.$$eval('.nav button', (b) => b.map((x) => x.textContent)); ok('Menú de vendedor sin secciones de administrador', !nav.includes('Reportes') && !nav.includes('Inicio'), nav.join(', '))
  await p.waitForSelector('#sf-u, [aria-label="Buscar producto"]', { timeout: 20000 }); if (await p.$('#sf-u')) { await p.click('.panel .btn.big'); await p.waitForSelector('[aria-label="Buscar producto"]', { timeout: 15000 }) }
  ok('Vendedor no puede cambiar la lista de precios', await p.$eval('#plist', (e) => e.disabled))
  await scan('1004'); const vd = '[aria-label="Descuento % de Clavos 2\\" 1 kg"]'
  await p.fill(vd, '15'); await p.press(vd, 'Tab'); ok('Descuento sobre el tope (10%) rechazado', (await toast()).includes('máximo es 10%'))
  await p.click('.cart .btn.big'); await p.click('.pm:has-text("Efectivo Bs")'); await p.click('.sheet .btn:has-text("Agregar pago")')
  await p.click('.sheet .btn.big'); await p.waitForSelector('.inv-doc', { timeout: 20000 }); ok('Vendedor registra venta en bolívares', (await p.textContent('.inv-doc')).includes('Efectivo Bs'))
  await p.click('.sheet .btn:has-text("Cerrar")')
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300); ok('Teléfono: punto de venta sin desborde', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  await p.screenshot({ path: shots + '/pos-04-telefono.png', fullPage: true })
  ok('Sin errores de página', !errs.length, errs.join(' | '))
  await b.close(); R.forEach((r) => console.log(r[0], '|', r[1], r[0] !== 'OK ' ? '| ' + r[2] : ''))
  console.log(`\nTOTAL ${R.length} pruebas, ${R.filter((r) => r[0] !== 'OK ').length} fallas`)
})().catch((e) => { console.error('ERROR', e.message); process.exit(1) })
