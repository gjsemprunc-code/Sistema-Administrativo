// Prueba de extremo a extremo: inicio, configuración, listas de precios, usuarios, gastos y reportes.
// Uso: node e2e/admin-gestion.cjs <clave-admin> <clave-vendedor> [capturas]
const { chromium } = require('playwright'); const fs = require('fs')
const [adminPass, vendPass, shots = '.'] = process.argv.slice(2)
const R = []; const ok = (n, c, d = '') => R.push([c ? 'OK ' : 'FALLA', n, String(d)])
const tag = Date.now().toString().slice(-5)
;(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined })
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage(); const errs = []
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()))
  const toast = async () => (await p.textContent('.toast')) || ''
  const waitToast = async (re) => { await p.waitForFunction((r) => new RegExp(r).test(document.querySelector('.toast')?.textContent || ''), re.source, { timeout: 25000 }).catch(() => {}); return toast() }
  const login = async (u, pw, view) => { await p.goto('http://localhost:4173/#' + view); await p.waitForSelector('#lu'); await p.fill('#lu', u); await p.fill('#lp', pw); await p.click('button[type=submit]'); await p.waitForSelector('.topbar h1, #cp-n', { timeout: 40000 }) }
  const go = async (label) => { await p.click(`.nav button:has-text("${label}")`); await p.waitForTimeout(700) }
  const logout = async () => { await p.click('.who button'); await p.waitForTimeout(400); if (await p.$('button:has-text("Salir de todas formas")')) await p.click('button:has-text("Salir de todas formas")'); await p.waitForSelector('#lu') }

  // ===== inicio =====
  await login('demo.admin', adminPass, 'inicio'); await p.waitForSelector('.kpis', { timeout: 20000 })
  const ini = await p.textContent('#root'); ok('Inicio con indicadores', ini.includes('Vendido hoy') && ini.includes('Cuentas por cobrar') && ini.includes('Más vendidos del mes'))
  ok('Inicio con alertas de lo que hay que atender', ini.includes('Para atender hoy') || ini.includes('Todo en orden'))
  ok('Alerta de turnos con diferencia (de pruebas anteriores)', ini.includes('turnos cerraron con diferencia'), '')
  await p.click('button:has-text("Ver turnos") >> nth=0'); await p.waitForTimeout(800); ok('La alerta lleva a la pantalla correcta', (await p.textContent('.topbar h1')) === 'Caja y turnos')
  await p.screenshot({ path: shots + '/ag-00-inicio.png' })

  // ===== configuración =====
  await go('Configuración'); await p.waitForSelector('#cf-i')
  await p.fill('#cf-i', '150'); await p.click('button:has-text("Guardar configuración")'); ok('IVA fuera de rango rechazado', (await waitToast(/IVA/)).includes('entre 0 y 100'))
  await p.fill('#cf-i', '16'); await p.fill('#cf-md', '12'); await p.fill('#cf-ft', 'Gracias por su compra · ' + tag); await p.click('button:has-text("Guardar configuración")')
  ok('Configuración guardada', (await waitToast(/guardada/)).includes('guardada'))
  await p.reload(); await p.waitForSelector('#cf-md', { timeout: 15000 }); ok('La configuración persiste al recargar', (await p.inputValue('#cf-md')) === '12' && (await p.inputValue('#cf-ft')).includes(tag))
  await p.fill('#cf-md', '10'); await p.click('button:has-text("Guardar configuración")'); await waitToast(/guardada/)
  // listas de precios
  const ln = 'Distribuidor ' + tag.slice(-3)
  await p.click('button:has-text("+ Nueva lista")'); await p.fill('#nl-n', 'Mala"<lista>'); await p.click('.sheet .btn.big'); ok('Nombre de lista con caracteres peligrosos rechazado', (await waitToast(/letras/)).includes('letras'))
  await p.fill('#nl-n', ln); await p.click('.sheet .btn.big'); await waitToast(/creada/); await p.waitForTimeout(800); ok('Lista de precios creada', (await p.textContent('#root')).includes(ln))
  await p.click('button:has-text("+ Nueva lista")'); await p.fill('#nl-n', ln); await p.click('.sheet .btn.big'); ok('Lista duplicada rechazada', (await waitToast(/existe/)).includes('existe')); await p.click('.sheet .x')
  await p.click('button:has-text("Ajuste masivo")'); await p.waitForSelector('#bk-v'); await p.selectOption('#bk-l', 'mayor'); await p.selectOption('#bk-c', 'Herramientas'); await p.selectOption('#bk-m', 'margin'); await p.fill('#bk-v', '35'); await p.click('.sheet .btn.big')
  ok('Ajuste masivo de precios', /\d+ precios ajustados/.test(await waitToast(/ajustados/)), await toast())

  // ===== usuarios =====
  await go('Usuarios'); await p.waitForSelector('table'); const un = 'demo.pedro' + tag.slice(-3)
  await p.click('button:has-text("+ Vendedor")'); await p.fill('#nu-n', 'Pedro Caja'); await p.fill('#nu-u', un); await p.click('.sheet .btn.big'); await p.waitForSelector('.cred code', { timeout: 15000 })
  const codes = await p.$$eval('.cred code', (c) => c.map((x) => x.textContent)); ok('Vendedor creado con clave generada en el servidor', codes[0] === un && codes[1].length === 10, codes.join(' / '))
  const pedroPass = codes[1]; await p.click('.sheet button:has-text("Listo")'); await p.waitForTimeout(800)
  ok('Administrador no ve botones para otros administradores', !(await p.locator('tr', { hasText: 'Administrador Demo' }).locator('button').count()))
  // ===== gastos =====
  await go('Gastos'); await p.waitForSelector('text=Gastos del mes por categoría')
  await p.click('button:has-text("+ Registrar gasto")'); await p.selectOption('#ex-c', 'Alquiler'); await p.selectOption('#ex-m', 'usd'); await p.fill('#ex-a', '150'); await p.fill('#ex-d', 'Alquiler ' + tag); await p.click('.sheet .btn.big')
  ok('Gasto registrado', (await waitToast(/registrado/)).includes('registrado')); await p.waitForTimeout(1000); ok('Gasto visible en el registro y por categoría', (await p.textContent('#root')).includes('Alquiler ' + tag))
  await p.screenshot({ path: shots + '/ag-01-gastos.png' })
  // ===== reportes =====
  await go('Reportes'); await p.waitForSelector('.inv-doc table', { timeout: 25000 }); await p.click('.chip:has-text("30 días")'); await p.waitForTimeout(2500)
  for (const n of ['Ventas por día', 'Por producto', 'Por método de pago', 'Por vendedor', 'Libro de ventas', 'Utilidad neta', 'Gastos', 'Compras', 'Turnos y diferencias', 'Descuentos', 'Inventario valorizado', 'Cuentas por cobrar']) {
    await p.click(`.chips .chip:has-text("${n}")`); await p.waitForSelector('.inv-doc table', { timeout: 25000 }); await p.waitForTimeout(300)
    const rows = await p.$$eval('.inv-doc tbody tr', (r) => r.length); const empty = (await p.textContent('.inv-doc tbody')).includes('No hay datos')
    ok('Reporte: ' + n, rows > 0 && (!empty || n === 'Cuentas por cobrar'), rows + (empty ? ' (vacío)' : ''))
  }
  await p.click('.chips .chip:has-text("Utilidad neta")'); await p.waitForTimeout(400)
  const ut = await p.$$eval('.inv-doc tbody tr', (r) => r.map((x) => [...x.children].map((c) => c.textContent)))
  ok('Utilidad neta descuenta los gastos', ut.some((r) => r[0] === 'Gasto: Alquiler') && ut.some((r) => r[0] === 'UTILIDAD NETA'), ut.map((r) => r.join('=')).join(' | '))
  await p.screenshot({ path: shots + '/ag-02-utilidad.png' })
  await p.click('.chips .chip:has-text("Libro de ventas")'); await p.waitForTimeout(400)
  const lb = await p.$$eval('.inv-doc tbody tr', (r) => r.map((x) => [...x.children].map((c) => c.textContent))); ok('Libro de ventas incluye notas de crédito en negativo', lb.some((r) => r[1] === 'Nota de crédito' && r[9].startsWith('-$')))
  ok('Libro de ventas con fila de totales', lb[lb.length - 1][0] === 'Total')
  await p.click('.chips .chip:has-text("Inventario valorizado")'); await p.waitForTimeout(600)
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('button:has-text("Descargar Excel")')]); const csv = fs.readFileSync(await dl.path(), 'utf8')
  ok('CSV descargado con encabezados y decimales con coma', csv.includes('Código;Producto') && /;\d+,\d{2}/.test(csv))
  await logout()

  // ===== vendedor nuevo y desactivación =====
  await login(un, pedroPass, 'vender'); await p.waitForSelector('#cp-n', { timeout: 15000 }); ok('Vendedor nuevo entra y debe crear su contraseña', true)
  const np = 'Pedro' + tag + 'Xy'; await p.fill('#cp-o', pedroPass); await p.fill('#cp-n', np); await p.fill('#cp-r', np); await p.click('form button:not([type=button])'); await p.waitForSelector('.nav', { timeout: 15000 })
  const nav = await p.$$eval('.nav button', (x) => x.map((y) => y.textContent)); ok('Vendedor sin Gastos, Reportes, Usuarios ni Configuración', !['Gastos', 'Reportes', 'Usuarios', 'Configuración', 'Compras'].some((x) => nav.includes(x)), nav.join(', '))
  await logout(); await login('demo.admin', adminPass, 'usuarios'); await p.waitForSelector('table')
  await p.locator('tr', { hasText: un }).locator('button:has-text("Desactivar")').click(); ok('Vendedor desactivado', (await waitToast(/desactivado/)).includes('desactivado')); await logout()
  await p.goto('http://localhost:4173/'); await p.fill('#lu', un); await p.fill('#lp', np); await p.click('button[type=submit]'); await p.waitForTimeout(4000)
  ok('Un vendedor desactivado no puede entrar', !!(await p.$('#lu')), await toast())
  await p.setViewportSize({ width: 390, height: 844 }); await login('demo.admin', adminPass, 'reportes'); await p.waitForTimeout(2500)
  ok('Teléfono: reportes sin desborde', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  await go('Configuración'); ok('Teléfono: configuración sin desborde', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  await go('Inicio'); await p.waitForTimeout(1500); ok('Teléfono: inicio sin desborde', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  ok('Sin errores de página', !errs.length, errs.join(' | '))
  await b.close(); R.forEach((r) => console.log(r[0], '|', r[1], r[0] !== 'OK ' ? '| ' + r[2] : ''))
  console.log(`\nTOTAL ${R.length} pruebas, ${R.filter((r) => r[0] !== 'OK ').length} fallas`)
})().catch((e) => { console.error('ERROR', e.message); process.exit(1) })
