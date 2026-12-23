import { test, expect } from '@playwright/test'

// Qué publica Vercel: cabeceras de seguridad, la versión nueva y una página de inicio que carga sin errores.
const VERSION = (process.env.HUMO_VERSION || '').slice(0, 7)

test('Cabeceras de seguridad activas', async ({ request }) => {
  const r = await request.get('/'); expect(r.status()).toBe(200)
  const h = r.headers()
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'")
  expect(h['content-security-policy']).toContain("default-src 'self'")
  expect(h['content-security-policy']).not.toMatch(/127\.0\.0\.1|localhost/)
  expect(h['x-frame-options']).toBe('DENY')
  expect(h['x-content-type-options']).toBe('nosniff')
  expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin')
  expect(h['strict-transport-security']).toBeTruthy()
})

test('Está publicada la versión nueva', async ({ request }) => {
  test.skip(!VERSION, 'sin versión que comparar (corrida diaria o manual)')
  // el CDN puede tardar unos segundos en servir la versión nueva
  await expect.poll(async () => {
    const html = await (await request.get('/', { headers: { 'cache-control': 'no-cache' } })).text()
    const js = [...html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1])
    for (const u of js) if ((await (await request.get(u)).text()).match(new RegExp('[`"\']' + VERSION + '[`"\']'))) return true   // la versión queda entre comillas en el código
    return false
  }, { timeout: 300_000, intervals: [10_000] }).toBe(true)
})

test('La página de inicio carga sin errores y el servicio de usuarios responde', async ({ page }) => {
  const errs: string[] = []
  page.on('pageerror', (e) => errs.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) errs.push(m.text()) })
  const t0 = Date.now(); await page.goto('/'); await expect(page.locator('#lu')).toBeVisible()
  expect(Date.now() - t0, 'la página tarda demasiado').toBeLessThan(15_000)
  await expect(page.locator('#lp')).toBeVisible()
  // un usuario que no existe: el servidor debe contestar «incorrectos» (no se crea ni se cambia nada)
  await page.fill('#lu', 'prueba.humo.inexistente'); await page.fill('#lp', 'no-es-una-clave'); await page.click('button[type=submit]')
  await expect(page.locator('body')).toContainText(/incorrect/i)
  await expect(page.locator('.nav')).toHaveCount(0)
  // aplicación instalable: el manifiesto y el service worker se publican
  expect((await page.request.get('/manifest.webmanifest')).status()).toBe(200)
  expect((await page.request.get('/sw.js')).status()).toBe(200)
  expect(errs).toEqual([])
})
