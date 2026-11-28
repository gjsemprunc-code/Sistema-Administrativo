// Prueba de extremo a extremo: inventario, importación, compras, proveedores y clientes (abonos, límite, permisos).
// Uso: node e2e/inventario-compras-clientes.cjs <clave-admin> <clave-vendedor> [capturas]
const { chromium } = require('playwright')
const [adminPass, vendPass, shots = '.'] = process.argv.slice(2)
const R = []; const ok = (n, c, d = '') => R.push([c ? 'OK ' : 'FALLA', n, String(d)])
const tag = Date.now().toString().slice(-5)
;(async () => {
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined })
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } }); const errs = []
  p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()))
  const toast = async () => (await p.textContent('.toast')) || ''
  const waitToast = async (re) => { await p.waitForFunction((r) => new RegExp(r).test(document.querySelector('.toast')?.textContent || ''), re.source, { timeout: 20000 }).catch(() => {}); return toast() }
  const login = async (u, pw, view) => { await p.goto('http://localhost:4173/#' + view); await p.waitForSelector('#lu'); await p.fill('#lu', u); await p.fill('#lp', pw); await p.click('button[type=submit]'); await p.waitForSelector('.topbar h1', { timeout: 15000 }) }
  const go = async (label) => { await p.click(`.nav button:has-text("${label}")`); await p.waitForTimeout(600) }
  const row = (txt) => p.locator('tbody tr', { hasText: txt }).first()
  const name = 'Taladro ' + tag, code = '2' + tag, bar = '759' + tag + '0001'

  // ===== ADMIN: inventario =====
  await login('demo.admin', adminPass, 'inventario'); await p.waitForSelector('text=Inventario valorizado', { timeout: 15000 })
  ok('Inventario con valorizado a costo', (await p.textContent('.kpis')).includes('valorizado'))
  await p.click('.btn:has-text("+ Producto")'); await p.fill('#ep-c', '1000'); await p.fill('#ep-n', 'Duplicado'); await p.fill('#ep-l-detal', '1'); await p.click('.sheet .btn.big')
  ok('Código duplicado rechazado', (await waitToast(/Ya existe/)).includes('Ya existe'))
  await p.fill('#ep-c', code); await p.fill('#ep-b', bar); await p.fill('#ep-n', name); await p.fill('#ep-k', 'Herramientas'); await p.fill('#ep-co', '30'); await p.fill('#ep-l-detal', '45'); await p.fill('#ep-l-mayor', '40'); await p.fill('#ep-s', '5')
  await p.click('.sheet .btn.big'); await waitToast(/guardado|Aviso/); await p.waitForTimeout(1200)
  ok('Producto creado con existencia inicial', (await row(name).textContent()).includes('5'), await row(name).textContent())
  await row(name).locator('button:has-text("Ajustar")').click(); await p.selectOption('#aj-t', 'set'); await p.fill('#aj-q', '8'); await p.click('.sheet .btn.big')
  ok('Ajuste por conteo físico', (await waitToast(/Existencia/)).includes(': 8'), await toast()); await p.waitForTimeout(1000)
  await p.click('.btn:has-text("Movimientos")'); await p.waitForSelector('.sheet table'); const mv = await p.textContent('.sheet')
  ok('Movimientos registran existencia inicial y ajuste', mv.includes('Existencia inicial') && mv.includes('Ajuste: Conteo'), ''); await p.click('.sheet .x')
  await row(name).locator('button:has-text("Desactivar")').click(); await waitToast(/desactivado/); await p.waitForTimeout(1000)
  ok('Producto desactivado sale de la lista', !(await p.textContent('tbody')).includes(name))
  await p.click('.chip:has-text("Inactivos")'); await p.waitForTimeout(300); await row(name).locator('button:has-text("Activar")').click(); await waitToast(/activado/); await p.waitForTimeout(1000)
  await p.click('.chip:has-text("Todos")'); ok('Producto reactivado', (await p.textContent('tbody')).includes(name))
  // importación
  await p.click('.btn:has-text("Importar lista")'); const ic = '3' + tag
  await p.fill('#imp-t', `${ic};Lija ${tag};Pinturas;0,50;1.234,56;10\n${ic};Repetida;Pinturas;1;2;3\n9${tag};Mala;X;1;abc;3`); await p.click('.sheet .btn.big')
  ok('Importación: 1 nuevo y 2 filas omitidas', /1 nuevos, 0 actualizados, 2 filas omitidas/.test(await waitToast(/nuevos/)), await toast()); await p.waitForTimeout(1200)
  ok('Importación lee 1.234,56 correctamente', (await row('Lija ' + tag).textContent()).includes('$1,234.56'), await row('Lija ' + tag).textContent())
  await p.screenshot({ path: shots + '/icc-01-inventario.png' })

  // ===== ADMIN: compras =====
  await go('Compras'); await p.waitForSelector('text=Proveedores')
  await p.click('.btn:has-text("+ Proveedor")'); await p.fill('#ns-n', 'Ferretera Central ' + tag); await p.fill('#ns-r', 'J-1' + tag); await p.click('.sheet .btn.big'); await waitToast(/Proveedor guardado/); await p.waitForTimeout(1000)
  ok('Proveedor creado', (await p.textContent('#root')).includes('Ferretera Central ' + tag))
  await p.click('.btn:has-text("Registrar compra")'); await p.selectOption('#pu-s', { label: 'Ferretera Central ' + tag }); await p.fill('#pu-d', 'F-' + tag)
  await p.selectOption('#pl-p', { label: `${code} · ${name} (hay 8)` }); await p.fill('#pl-q', '4'); await p.fill('#pl-c', '-1'); await p.click('.sheet .btn:has-text("Agregar a la compra")')
  ok('Costo negativo rechazado', (await waitToast(/negativo/)).includes('negativo'))
  await p.fill('#pl-c', '28'); await p.click('.sheet .btn:has-text("Agregar a la compra")'); await p.click('.sheet .btn.big')
  ok('Compra registrada', /Compra C-\d+ guardada/.test(await waitToast(/Compra/)), await toast()); await p.waitForTimeout(1200)
  await row('F-' + tag).click(); await p.waitForSelector('.sheet table'); ok('Detalle de la compra', (await p.textContent('.sheet')).includes(name))
  await p.click('.sheet .btn.big:has-text("Marcar como pagada")'); ok('Compra marcada como pagada', (await waitToast(/pagada/)).includes('pagada')); await p.waitForTimeout(1000)
  await go('Inventario'); await p.waitForTimeout(800); ok('La compra suma existencia y actualiza el costo', /12/.test(await row(name).textContent()) && (await row(name).textContent()).includes('$28.00'), await row(name).textContent())
  await p.screenshot({ path: shots + '/icc-02-compras.png' })

  // ===== ADMIN: clientes =====
  await go('Clientes'); await p.waitForSelector('text=Por cobrar')
  await p.click('.btn:has-text("+ Cliente")'); await p.fill('#nk-n', 'Duplicado'); await p.fill('#nk-d', 'V-9.876.543'); await p.click('.sheet .btn.big')
  ok('Cédula duplicada rechazada (con o sin puntos)', (await waitToast(/Ya existe/)).includes('Ramón'), await toast()); await p.click('.sheet .x')
  await row('Andrea López').click(); await p.click('.sheet .btn:has-text("Editar datos")'); await p.fill('#nk-lim', '15'); await p.click('.sheet .btn.big'); await waitToast(/actualizado/); await p.waitForTimeout(1000)
  ok('Límite de crédito asignado', (await row('Andrea López').textContent()).includes('$15.00'))
  // venta a crédito a Andrea desde el punto de venta
  await go('Vender'); await p.waitForSelector('#sf-u, [aria-label="Buscar producto"]', { timeout: 15000 }); if (await p.$('#sf-u')) { await p.click('.panel .btn.big'); await p.waitForSelector('[aria-label="Buscar producto"]') }
  await p.fill('[aria-label="Buscar producto"]', '1007'); await p.press('[aria-label="Buscar producto"]', 'Enter'); await p.fill('#pcq', 'Andrea'); await p.click('.cart .btn.ghost.sm'); await p.waitForTimeout(600)
  await p.click('.cart .btn.big'); await p.click('.pm:has-text("Crédito")'); await p.click('.sheet .btn:has-text("Agregar pago")'); await p.click('.sheet .btn.big'); await p.waitForSelector('.inv-doc', { timeout: 20000 }); await p.click('.sheet .btn:has-text("Cerrar")')
  await go('Clientes'); await p.waitForTimeout(600); ok('La deuda aparece en clientes', (await row('Andrea López').textContent()).includes('$2.32'), await row('Andrea López').textContent())
  await row('Andrea López').click(); await p.waitForSelector('#rc-a'); await p.selectOption('#rc-m', 'usd'); await p.fill('#rc-a', '50'); await p.click('.sheet .btn:has-text("Registrar abono")')
  ok('Abono mayor a la deuda rechazado', (await waitToast(/supera/)).includes('supera'))
  ok('Cobro por WhatsApp disponible', !!(await p.$('.sheet a:has-text("Cobrar por WhatsApp")')))
  await p.fill('#rc-a', '2.32'); await p.click('.sheet .btn:has-text("Registrar abono")'); await waitToast(/Abono registrado/); await p.waitForTimeout(1200)
  ok('Abono salda la deuda', (await p.textContent('.sheet .kpis')).includes('$0.00')); ok('Historial con compra y abono', (await p.textContent('.sheet')).includes('Abono · Efectivo $'))
  await p.screenshot({ path: shots + '/icc-03-cliente.png' }); await p.click('.sheet .x'); await p.click('.who button'); await p.waitForSelector('#lu')

  // ===== VENDEDOR =====
  await login('demo.ventas', vendPass, 'inventario'); await p.waitForSelector('table', { timeout: 15000 })
  const nav = await p.$$eval('.nav button', (x) => x.map((y) => y.textContent)); ok('Vendedor no ve Compras', !nav.includes('Compras'), nav.join(', '))
  ok('Vendedor no ve costos ni botones de administración', !(await p.textContent('thead')).includes('Costo') && !(await p.$('button:has-text("Ajustar")')))
  await go('Clientes'); await p.waitForSelector('table'); ok('Vendedor no ve saldos ni totales', !(await p.textContent('#root')).includes('Por cobrar') && !(await p.textContent('thead')).includes('Saldo'))
  await p.click('.btn:has-text("+ Cliente")'); ok('Vendedor no puede asignar límite', !(await p.$('#nk-lim')))
  await p.fill('#nk-n', 'Cliente Mostrador ' + tag); await p.fill('#nk-d', 'V-3' + tag); await p.click('.sheet .btn.big'); ok('Vendedor registra cliente', (await waitToast(/guardado/)).includes('guardado'))
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300); ok('Teléfono: clientes sin desborde', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  await go('Inventario'); await p.waitForTimeout(500); ok('Teléfono: inventario sin desborde', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 390)
  ok('Sin errores de página', !errs.length, errs.join(' | '))
  await b.close(); R.forEach((r) => console.log(r[0], '|', r[1], r[0] !== 'OK ' ? '| ' + r[2] : ''))
  console.log(`\nTOTAL ${R.length} pruebas, ${R.filter((r) => r[0] !== 'OK ').length} fallas`)
})().catch((e) => { console.error('ERROR', e.message); process.exit(1) })
