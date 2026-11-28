// Cálculos del punto de venta. Son una vista previa: el servidor (register_sale) recalcula todo con las mismas reglas.
export type Product = { id: string; code: string; barcode: string | null; name: string; category: string; prices: Record<string, number>; taxable: boolean; stock: number; min_stock: number; active: boolean; image_path?: string | null }
export type Customer = { id: string; name: string; doc: string | null; phone: string | null; price_list: string; credit_limit: number }
export type Line = { product_id: string; qty: number; discount: number }
export type Pay = { method: Method; amount_native: number; reference?: string; usd: number; base: number; igtf: number }
export type Method = 'usd' | 'ves' | 'pm' | 'pos' | 'zelle' | 'credito'

export const METHODS: { k: Method; n: string; cur: 'USD' | 'VES' }[] = [
  { k: 'usd', n: 'Efectivo $', cur: 'USD' }, { k: 'ves', n: 'Efectivo Bs', cur: 'VES' }, { k: 'pm', n: 'Pago Móvil', cur: 'VES' },
  { k: 'pos', n: 'Punto de venta', cur: 'VES' }, { k: 'zelle', n: 'Zelle', cur: 'USD' }, { k: 'credito', n: 'Crédito', cur: 'USD' },
]
export const M = Object.fromEntries(METHODS.map((m) => [m.k, m])) as Record<Method, (typeof METHODS)[number]>
export const FX: Method[] = ['usd', 'zelle']
export const NEEDREF: Method[] = ['pm', 'zelle', 'pos']

export const priceOf = (p: Product, list: string) => p.prices[list] ?? p.prices.detal ?? 0
export const combDisc = (a: number, b: number) => 100 - (100 - (a || 0)) * (100 - (b || 0)) / 100
export const lineNet = (p: Product, list: string, d: number, sd: number) => Math.round(priceOf(p, list) * (100 - (d || 0)) / 100 * (100 - (sd || 0)) / 100)

export function cartCalc(lines: Line[], prods: Map<string, Product>, list: string, sd: number, iva: number) {
  let sub = 0, tax = 0, gross = 0
  for (const l of lines) {
    const p = prods.get(l.product_id); if (!p) continue
    const v = Math.round(lineNet(p, list, l.discount, sd) * l.qty)
    gross += Math.round(priceOf(p, list) * l.qty); sub += v; tax += Math.round(v * (p.taxable ? iva : 0) / 100)
  }
  return { sub, iva: tax, total: sub + tax, gross, desc: gross - sub }
}

/** Mismo cálculo de pago que el servidor: IGTF solo sobre lo aplicado a la cuenta, crédito sin vuelto. */
export function addPay(pays: Pay[], total: number, method: Method, native: number, rate: number, igtfOn: boolean, reference?: string): Pay {
  const paid = pays.reduce((a, p) => a + p.base, 0), rem = total - paid
  let usd = M[method].cur === 'USD' ? Math.round(native * 100) : Math.round(native / rate * 100), base = usd, igtf = 0
  if (method === 'credito') { usd = base = Math.min(usd, Math.max(rem, 0)); native = usd / 100 }
  else {
    if (igtfOn && FX.includes(method)) { const applied = Math.max(0, Math.min(rem, Math.round(usd / 1.03))); igtf = Math.round(applied * 0.03); base = usd - igtf }
    if (rem > 0 && Math.abs(base - rem) <= 1) base = rem
  }
  return { method, amount_native: Math.round(native * 100) / 100, reference, usd, base, igtf }
}
export const suggest = (rem: number, method: Method, rate: number, igtfOn: boolean) => {
  if (rem <= 0) return ''
  const c = igtfOn && FX.includes(method) ? Math.round(rem * 1.03) : rem
  return (M[method].cur === 'USD' ? c / 100 : c / 100 * rate).toFixed(2)
}
export const fmtNative = (n: number, m: Method) => M[m].cur === 'USD' ? '$' + n.toFixed(2) : 'Bs ' + n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
