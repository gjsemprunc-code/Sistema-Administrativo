// Cálculos del punto de venta. Son una vista previa: el servidor (register_sale) recalcula todo con las mismas reglas.
export type Product = { id: string; code: string; barcode: string | null; name: string; category: string; prices: Record<string, number>; taxable: boolean; stock: number; min_stock: number; active: boolean; image_path?: string | null }
export type Customer = { id: string; name: string; doc: string | null; phone: string | null; price_list: string; credit_limit: number; address?: string | null; comuna?: string | null; city?: string | null; email?: string | null; giro?: string | null }
export type Line = { product_id: string; qty: number; discount: number }
export type Pay = { method: Method; amount_native: number; reference?: string; usd: number; base: number; igtf: number; method_id?: string; label?: string }
export type Method = 'usd' | 'ves' | 'pm' | 'pos' | 'zelle' | 'credito'

import { useEffect, useState } from 'react'
import { isCL } from './country'
import { sb } from './supabase'
// Los códigos internos son los mismos en los dos países; cambia el nombre que se muestra (y en Chile no hay Bs ni Zelle).
const mk = (k: Method, ve: string, cl: string, cur: 'USD' | 'VES') => ({ k, cur, get n() { return isCL() ? cl : ve } })
export const ALL_METHODS = [
  mk('usd', 'Efectivo $', 'Efectivo', 'USD'), mk('ves', 'Efectivo Bs', 'Efectivo Bs', 'VES'), mk('pm', 'Pago Móvil', 'Transferencia', 'VES'),
  mk('pos', 'Punto de venta', 'Tarjeta (débito o crédito)', 'VES'), mk('zelle', 'Zelle', 'Zelle', 'USD'), mk('credito', 'Crédito', 'Crédito de la casa', 'USD'),
]
/** Medios de pago del país vigente. */
export const methods = () => (isCL() ? ALL_METHODS.filter((m) => m.k !== 'ves' && m.k !== 'zelle') : ALL_METHODS)
/** Compatibilidad: lista de Venezuela. Usa methods() para respetar el país. */
export const METHODS = ALL_METHODS
export const M = Object.fromEntries(ALL_METHODS.map((m) => [m.k, m])) as Record<Method, (typeof ALL_METHODS)[number]>

// ── Catálogo de métodos de pago del comercio (029). Cada método tiene un tipo (Method) que decide moneda, IGTF y caja.
export type PM = { id: string; name: string; kind: Method; need_ref: boolean; active: boolean; sort: number }
let CAT: PM[] = []
const catSubs = new Set<() => void>()
const setCatalog = (list: PM[], key?: string) => {
  CAT = [...list].sort((a, b) => a.sort - b.sort)
  if (key) try { localStorage.setItem(key, JSON.stringify(CAT)) } catch { /* sin almacenamiento */ }
  catSubs.forEach((f) => f())
}
/** Carga el catálogo (primero la copia del equipo, para vender sin internet). */
export async function loadCatalog(uid: string) {
  const key = `cc:cache:pm:${uid}`
  if (!CAT.length) try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (Array.isArray(c)) setCatalog(c) } catch { /* copia dañada */ }
  const { data, error } = await sb.from('payment_methods').select('id,name,kind,need_ref,active,sort').order('sort')
  if (!error && data) setCatalog(data as PM[], key)
}
/** Vuelve a dibujar el componente cuando cambia el catálogo. */
export function useCatalog() {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick((x) => x + 1); catSubs.add(f); return () => { catSubs.delete(f) } }, [])
  return CAT
}
/** Todos los métodos del comercio (activos e inactivos). */
export const catalog = () => CAT
/** Métodos activos para cobrar. Si el catálogo todavía no cargó, los de siempre (sin id: el servidor usa el primero del tipo). */
export const payMethods = (): PM[] => {
  const a = CAT.filter((m) => m.active)
  return a.length ? a : methods().map((m, i) => ({ id: '', name: m.n, kind: m.k, need_ref: needRef(m.k) && m.k !== 'pos', active: true, sort: i }))
}
/** Clave estable de un método (id, o el tipo si es de la lista de respaldo). */
export const pmKey = (m: PM) => m.id || m.kind
/** Nombre de un pago: el del catálogo; un registro anterior al catálogo conserva el nombre genérico de su tipo
 *  (en Chile, «Tarjeta (débito o crédito)», porque entonces no se distinguía). */
export const pmName = (id: string | null | undefined, kind: string) =>
  (id && CAT.find((m) => m.id === id)?.name) || M[kind as Method]?.n || kind
/** Nombre del primer método activo de un tipo (para elegir efectivo o transferencia en reintegros y caja). */
export const kindName = (kind: Method) => CAT.find((m) => m.kind === kind && m.active)?.name || CAT.find((m) => m.kind === kind)?.name || M[kind]?.n || kind
/** Datos a enviar al servidor por un método elegido en una lista (por su clave). */
export const pmSend = (list: PM[], key: string) => { const m = list.find((x) => pmKey(x) === key) || list[0]; return { method: m.kind, method_id: m.id || undefined } }
export const KIND_LABEL: Record<Method, string> = { usd: 'Efectivo en divisa', ves: 'Efectivo en bolívares', pm: 'Transferencia o pago móvil', pos: 'Tarjeta / punto de venta', zelle: 'Divisa digital (Zelle, Binance…)', credito: 'Crédito de la casa' }
export const kindLabel = (k: Method) => (isCL() && k === 'usd' ? 'Efectivo' : isCL() && k === 'pm' ? 'Transferencia' : isCL() && k === 'pos' ? 'Tarjeta' : KIND_LABEL[k])

export const FX: Method[] = ['usd', 'zelle']
export const NEEDREF: Method[] = ['pm', 'zelle', 'pos']
/** ¿Pide referencia? En Chile es opcional (transferencia) o no aplica (tarjeta). */
export const needRef = (m: Method) => !isCL() && NEEDREF.includes(m)
/** Palabra de la moneda del monto de un medio de pago. */
export const curWord = (m: Method) => (isCL() ? 'pesos' : M[m].cur === 'USD' ? 'dólares' : 'bolívares')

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
  if (isCL()) tax = Math.round((sub + tax) / 100) * 100 - sub      // Chile: total en pesos enteros, como el servidor
  return { sub, iva: tax, total: sub + tax, gross, desc: gross - sub }
}

/** Mismo cálculo de pago que el servidor: IGTF solo sobre lo aplicado a la cuenta, crédito sin vuelto. */
/** Porcentaje de IGTF que aplica el comercio (0 si no lo cobra). */
export const igtfPct = (co: { igtf: boolean; igtf_rate?: number | string | null }) => (co.igtf ? Number(co.igtf_rate ?? 3) : 0)
export function addPay(pays: Pay[], total: number, method: Method, native: number, rate: number, igtfP: number, reference?: string): Pay {
  const paid = pays.reduce((a, p) => a + p.base, 0), rem = total - paid
  let usd = M[method].cur === 'USD' ? Math.round(native * 100) : Math.round(native / rate * 100), base = usd, igtf = 0
  if (method === 'credito') { usd = base = Math.min(usd, Math.max(rem, 0)); native = usd / 100 }
  else {
    if (igtfP > 0 && FX.includes(method)) { const applied = Math.max(0, Math.min(rem, Math.round(usd / (1 + igtfP / 100)))); igtf = Math.round(applied * igtfP / 100); base = usd - igtf }
    if (rem > 0 && Math.abs(base - rem) <= 1) base = rem
  }
  return { method, amount_native: Math.round(native * 100) / 100, reference, usd, base, igtf }
}
export const suggest = (rem: number, method: Method, rate: number, igtfP: number) => {
  if (rem <= 0) return ''
  const c = igtfP > 0 && FX.includes(method) ? Math.round(rem * (1 + igtfP / 100)) : rem
  if (isCL()) return String(Math.round(c / 100))
  return (M[method].cur === 'USD' ? c / 100 : c / 100 * rate).toFixed(2)
}
export const fmtNative = (n: number, m: Method) => isCL() ? '$' + Math.round(n).toLocaleString('es-CL') : M[m].cur === 'USD' ? '$' + n.toFixed(2) : 'Bs ' + n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
