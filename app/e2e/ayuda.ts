import { test as base, expect, type Page, type Browser } from '@playwright/test'
import { execFileSync } from 'node:child_process'

export const CLAVE = 'Prueba-Local-123'

/** Consulta la base local de pruebas (nunca producción). */
export function sql(q: string): string {
  return execFileSync('psql', ['-X', '-At', '-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-c', q],
    { env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD || 'postgres' } }).toString().trim()
}

/** Cada recorrido falla si la página tiene un error de JavaScript. */
export const test = base.extend<{ entrar: (u: string) => Promise<Page> }>({
  entrar: async ({ browser }, use) => {
    const errs: string[] = []; const pages: Page[] = []
    await use(async (u: string) => {
      const ctx = await (browser as Browser).newContext(); const p = await ctx.newPage(); pages.push(p)
      p.on('pageerror', (e) => errs.push(u + ': ' + e.message)); p.on('dialog', (d) => d.accept())
      await p.goto('/'); await p.fill('#lu', u); await p.fill('#lp', CLAVE); await p.click('button[type=submit]')
      await p.waitForSelector('.nav'); return p
    })
    for (const p of pages) await p.context().close()
    expect(errs, 'errores de JavaScript en la página').toEqual([])
  },
})
export { expect }

export const ir = async (p: Page, seccion: string) => { await p.click(`.nav button:text-is("${seccion}")`); await expect(p.locator('.topbar h1')).toHaveText(seccion) }
export const aviso = (p: Page) => p.locator('.toast').last()
export const cerrarHojas = async (p: Page) => { for (let i = 0; i < 3 && await p.locator('.sheet').count(); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(300) } }

/** Abre el turno desde Vender si hace falta (fondo en cero). */
export async function abrirTurno(p: Page) {
  await ir(p, 'Vender')
  await p.waitForSelector('#sf-u, [aria-label="Buscar producto"]')
  if (await p.locator('#sf-u').count()) { await p.fill('#sf-u', '0'); await p.click('.btn.big:has-text("Abrir turno")') }
  await p.waitForSelector('[aria-label="Buscar producto"]')
}

export async function agregar(p: Page, codigo: string, cant = 1) {
  await p.fill('[aria-label="Buscar producto"]', codigo); await p.press('[aria-label="Buscar producto"]', 'Enter')
  if (cant > 1) { const q = p.locator('.cart input[aria-label^="Cantidad"]').last(); await q.fill(String(cant)); await q.press('Tab') }
}

export async function pagar(p: Page, metodo: string, monto?: number, ref?: string) {
  await p.click(`.sheet .pm:has-text("${metodo}")`)
  if (monto != null) await p.fill('#pamt', String(monto))
  if (ref && await p.locator('#pref').count()) await p.fill('#pref', ref)
  await p.click('.sheet .btn:has-text("Agregar pago")')
}

/** Registra la venta y espera el comprobante con el documento fiscal emitido. Devuelve el número de venta. */
export async function registrar(p: Page): Promise<string> {
  await p.click('.sheet .btn.big:has-text("Registrar venta")')
  await expect(p.locator('.sheet .inv-doc')).toBeVisible()
  await expect(p.locator('.sheet[aria-label="Cobrar"]')).toHaveCount(0)      // la ventana de cobro se cierra sola
  await expect(p.locator('.sheet .fiscal-st').first()).toContainText(/emitida/, { timeout: 30_000 })
  const doc = await p.locator('.sheet .inv-doc').innerText()
  return (doc.match(/[A-Z]{2}-\d{6}/) || [''])[0]
}
