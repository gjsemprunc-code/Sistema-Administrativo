// Prueba de extremo a extremo: Ventas (filtros, devoluciones con autorización) y Caja (gastos, cierre, cierre forzado, conciliación).
// Uso: node e2e/ventas-caja.cjs <clave-admin> <clave-vendedor> [capturas]
const { chromium } = require('playwright')
const [adminPass, vendPass, shots = '.'] = process.argv.slice(2)
const R = []; const ok = (n, c, d = '') => R.push([c ? 'OK ' : 'FALLA', n, String(d)])
;(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined })
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); const errs = []
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()))
  const toast = async () => (await p.textContent('.toast')) || ''
  const waitToast = async (re) => { await p.waitForFunction((r) => new RegExp(r).test(document.querySelector('.toast')?.textContent || ''), re.source, { timeout: 15000 }).catch(() => {}); return toast() }
  const login = async (u, pw, view) => { await p.goto('http://localhost:4173/#' + view); await p.waitForSelector('#lu'); await p.fill('#lu', u); await p.fill('#lp', pw); await p.click('button[type=submit]'); await p.waitForSelector('.topbar h1', { timeout: 15000 }) }
  const go = async (label) => { await p.click(`.nav button:has-text("${label}")`); await p.waitForTimeout(300) }
  const logout = async () => { await p.click('.who button'); await p.waitForSelector('#lu') }
  const ensureShift = async () => { await p.waitForSelector('#sf-u, .kpi', { timeout: 20000 }); if (await p.$('#sf-u')) { await p.click('.panel .btn.big'); await p.waitForSelector('.kpi', { timeout: 15000 }) } }

  // ===== VENDEDOR: caja =====
  await login('demo.ventas', vendPass, 'caja'); await ensureShift()
  ok('Caja del vendedor con lo esperado', (await p.textContent('.kpis')).includes('Efectivo $ esperado'))
  const before = await p.textContent('.kpis .kpi:nth-child(2) .num')
  await p.click('.btn:has-text("Retiro o gasto")'); await p.selectOption('#ex-m', 'usd'); await p.fill('#ex-a', '99999'); await p.fill('#ex-d', 'Flete'); await p.click('.sheet .btn.big')
  ok('Retiro mayor al efectivo rechazado', (await waitToast(/efectivo/)).includes('No hay suficiente efectivo'))
  await p.fill('#ex-a', '1'); await p.click('.sheet .btn.big'); await waitToast(/registrado/); await p.waitForTimeout(800)
  ok('Gasto del turno registrado y visible', (await p.textContent('#root')).includes('Flete'))
  const after = await p.textContent('.kpis .kpi:nth-child(2) .num'); ok('El gasto descuenta el efectivo esperado', before !== after, before + ' → ' + after)

  // ===== VENDEDOR: ventas y devolución autorizada =====
  await go('Ventas'); await p.waitForSelector('table'); await p.click('.chip:has-text("30 días")'); await p.waitForTimeout(800)
  const rows = await p.$$eval('tbody tr.click', (r) => r.map((x) => x.textContent)); ok('Vendedor ve solo sus ventas', rows.length > 0 && rows.every((r) => !r.includes('Administrador Demo')), rows.length)
  await p.click('tbody tr.click:not(:has-text("Devuelta")) >> nth=0'); await p.waitForSelector('.inv-doc', { timeout: 15000 })
  await p.click('.sheet .btn:has-text("autoriza el administrador")'); await p.waitForSelector('#au-u', { timeout: 15000 })
  await p.fill('.sheet [aria-label^="Devolver"] >> nth=0', '1'); await p.fill('#au-u', 'demo.admin'); await p.fill('#au-p', 'Incorrecta123'); await p.click('.sheet .btn.big:has-text("Emitir")')
  ok('Clave de administrador incorrecta rechazada', (await waitToast(/incorrect/)).includes('incorrectos'))
  await p.fill('#au-p', adminPass); await p.selectOption('#rt-m', 'pm').catch(() => {}); await p.click('.sheet .btn.big:has-text("Emitir")')
  ok('Devolución autorizada por el administrador', /Nota de crédito NC-FD-\d+ emitida/.test(await waitToast(/Nota de crédito/)), await toast())
  await p.waitForTimeout(1200); ok('El comprobante muestra la nota de crédito', (await p.textContent('.inv-doc')).includes('Notas de crédito'))
  await p.screenshot({ path: shots + '/vc-01-devolucion.png' }); await p.click('.sheet .btn:has-text("Cerrar")')

  // ===== VENDEDOR: cierre de turno y reapertura =====
  await go('Caja y turnos'); await p.waitForSelector('[aria-label="Billetes de $20"]', { timeout: 15000 })
  await p.click('.btn.big:has-text("Cerrar turno")'); ok('No cierra sin contar billetes', (await waitToast(/Cuenta/)).includes('Cuenta los billetes'))
  await p.fill('[aria-label="Billetes de $20"]', '1'); await p.fill('[aria-label="Billetes de Bs 500"]', '1'); await p.waitForTimeout(200)
  ok('Diferencias calculadas al contar', (await p.textContent('.cols')).match(/Cuadra|[+−-]\$|Bs/) !== null)
  await p.screenshot({ path: shots + '/vc-02-cierre.png' })
  await p.click('.btn.big:has-text("Cerrar turno")'); ok('Turno cerrado', /Turno cerrado/.test(await waitToast(/Turno cerrado/)))
  await p.waitForSelector('#sf-u', { timeout: 15000 }); await p.click('.panel .btn.big'); await p.waitForSelector('.kpi', { timeout: 15000 }); ok('Vendedor abre un turno nuevo', true)
  await logout()

  // ===== ADMINISTRADOR =====
  await login('demo.admin', adminPass, 'ventas'); await p.waitForSelector('table'); await p.click('.chip:has-text("30 días")'); await p.waitForTimeout(800)
  await p.selectOption('#vu', { label: 'María Vendedora' }); await p.waitForTimeout(300)
  const vr = await p.$$eval('tbody tr.click', (r) => r.map((x) => x.textContent)); ok('Filtro por vendedor', vr.length > 0 && vr.every((r) => r.includes('María Vendedora')), vr.length)
  await p.selectOption('#vu', ''); await p.selectOption('#vm', 'pm'); await p.waitForTimeout(300)
  const pr = await p.$$eval('tbody tr.click', (r) => r.map((x) => x.textContent)); ok('Filtro por método de pago', pr.length > 0 && pr.every((r) => r.includes('Pago Móvil')), pr.length)
  ok('Total neto descuenta devoluciones', (await p.textContent('.kpis')).includes('devoluciones'))
  await go('Caja y turnos'); await ensureShift().catch(() => {})
  await p.waitForSelector('text=Conciliación de pagos', { timeout: 15000 })
  ok('Administrador ve el turno cerrado del vendedor', (await p.textContent('#root')).includes('María Vendedora'))
  ok('Turno en curso del vendedor visible', (await p.textContent('#root')).includes('En curso'))
  const pend0 = await p.$$eval('button:has-text("Verificar")', (x) => x.length); await p.click('button:has-text("Verificar") >> nth=0'); await waitToast(/verificado/); await p.waitForTimeout(1200)
  const pend1 = await p.$$eval('button:has-text("Verificar")', (x) => x.length); ok('Verificar pago en la conciliación', pend1 === pend0 - 1, pend0 + ' → ' + pend1)
  await p.click('.panel .btn.sm.ghost:has-text("Cerrar turno")'); await p.waitForSelector('[aria-label="Efectivo $ contado"]', { timeout: 15000 }); await p.click('.sheet .btn.big')
  ok('Administrador cierra el turno de un cajero', /Turno cerrado/.test(await waitToast(/Turno cerrado/)))
  await p.waitForTimeout(1200); ok('Queda registrado quién lo cerró', (await p.textContent('#root')).includes('cerrado por Administrador Demo'))
  await p.screenshot({ path: shots + '/vc-03-admin-caja.png', fullPage: true })
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300); ok('Teléfono: caja sin desborde', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  await go('Ventas'); await p.waitForTimeout(500); ok('Teléfono: ventas sin desborde', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  ok('Sin errores de página', !errs.length, errs.join(' | '))
  await b.close(); R.forEach((r) => console.log(r[0], '|', r[1], r[0] !== 'OK ' ? '| ' + r[2] : ''))
  console.log(`\nTOTAL ${R.length} pruebas, ${R.filter((r) => r[0] !== 'OK ').length} fallas`)
})().catch((e) => { console.error('ERROR', e.message); process.exit(1) })
