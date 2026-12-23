import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { canSee, can } from '../../lib/menus'
import { useSession } from '../../lib/session'
import { usd, num, fdate, ftime } from '../../lib/format'
import { M, pmName, type Method } from '../../lib/pos'
import { downloadCsv, logExport } from '../../lib/data'
import { useLoad, Loading, useToast } from '../../ui/kit'
import { logoUrl } from '../../lib/logo'
import { isCL, cfg, idFmt } from '../../lib/country'

type Rep = { cols: string[]; money: number[]; sum: number[]; rows: (string | number)[][]; keys?: string[]; note?: string }
const day = (d: Date) => d.toISOString().slice(0, 10)

async function load(from: string, to: string) {
  const a = new Date(from + 'T00:00').toISOString(), b = new Date(new Date(to + 'T00:00').getTime() + 864e5).toISOString()
  // El servidor solo entrega los datos si la sección Reportes está habilitada para este usuario.
  return rpc<{ sales: any[]; credits: any[]; purchases: any[]; expenses: any[]; expenses_blocked?: boolean; fiscal?: any[]; shifts: any[]; users: any[]; customers: any[]; suppliers: any[]; branches?: any[]; purchase_items?: any[] }>('report_range', { p_from: a, p_to: b })
}
async function loadNow() {
  const [r, pu] = await Promise.all([rpc<{ products: any[]; customers: any[]; stock?: any[]; warehouses?: any[] }>('report_now'),
    sb.from('purchases').select('number,total,paid,due_date,created_at,suppliers(name,rif,credit_days)').neq('status', 'pagada').limit(2000)])
  return { payables: (pu.data || []) as any[], stock: r.stock || [], warehouses: r.warehouses || [], products: r.products.map((x) => ({ ...x, cost: Number(x.cost) || 0 })), customers: r.customers.map((x) => ({ ...x, balance: Number(x.balance) || 0 })) }
}

const LIST: [string, string, boolean?][] = [['dia', 'Ventas por día'], ['producto', 'Por producto'], ['metodo', 'Por método de pago'], ['vendedor', 'Por vendedor'], ['libro', 'Libro de ventas'], ['utilidad', 'Utilidad neta'],
  ['gastos', 'Gastos'], ['compras', 'Compras'], ['proveedor', 'Compras por proveedor'], ['costos', 'Variación de costos'], ['turnos', 'Turnos y diferencias'], ['descuentos', 'Descuentos'], ['sucursal', 'Por sucursal'], ['inventario', 'Inventario valorizado', true], ['rotacion', 'Rotación y antigüedad', true], ['cobrar', 'Cuentas por cobrar', true], ['pagar', 'Cuentas por pagar', true], ['fiscal', 'Documentos fiscales']]

function build(k: string, d: any, now: any, rate: number, x: { sup?: string; age?: any[] } = {}): Rep {
  const uname = (id: string) => d?.users.find((u: any) => u.id === id)?.name || '—'
  const cust = (id: string | null) => d?.customers.find((c: any) => c.id === id)
  const S = d?.sales || [], N = d?.credits || []
  const itemsCost = (it: any[]) => it.reduce((a, i) => a + Number(i.cost) * Number(i.qty), 0)
  switch (k) {
    case 'dia': { const g: Record<string, number[]> = {}
      S.forEach((s: any) => { const x = g[s.created_at.slice(0, 10)] ||= [0, 0, 0, 0, 0]; x[0]++; x[1] += +s.subtotal; x[2] += +s.iva; x[3] += +s.total; x[4] += +s.subtotal - itemsCost(s.sale_items) })
      N.forEach((n: any) => { const x = g[n.created_at.slice(0, 10)] ||= [0, 0, 0, 0, 0]; x[1] -= +n.subtotal; x[2] -= +n.iva; x[3] -= +n.total; x[4] -= +n.subtotal - itemsCost(n.credit_note_items) })
      return { cols: ['Fecha', 'Ventas', 'Subtotal', 'IVA', 'Total neto', 'Ganancia bruta'], money: [2, 3, 4, 5], sum: [1, 2, 3, 4, 5], rows: Object.keys(g).sort().reverse().map((x) => [x.split('-').reverse().join('/'), ...g[x]]) } }
    case 'producto': { const g: Record<string, number[]> = {}
      S.forEach((s: any) => s.sale_items.forEach((i: any) => { const x = g[i.name] ||= [0, 0, 0]; x[0] += +i.qty; x[1] += Math.round(+i.price * +i.qty); x[2] += Math.round(+i.cost * +i.qty) }))
      N.forEach((n: any) => n.credit_note_items.forEach((i: any) => { const x = g[i.name] ||= [0, 0, 0]; x[0] -= +i.qty; x[1] -= Math.round(+i.price * +i.qty); x[2] -= Math.round(+i.cost * +i.qty) }))
      return { cols: ['Producto', 'Unidades netas', 'Vendido (sin IVA)', 'Costo', 'Ganancia'], money: [2, 3, 4], sum: [1, 2, 3, 4], rows: Object.entries(g).sort((a, b) => b[1][1] - a[1][1]).map(([n, x]) => [n, x[0], x[1], x[2], x[1] - x[2]]) } }
    case 'metodo': { const g: Record<string, number[]> = {}
      // un renglón por método del catálogo (los pagos anteriores al catálogo se suman al primero de su tipo)
      const kindOf: Record<string, string> = {}
      S.forEach((s: any) => s.payments.forEach((p: any) => { const n = pmName(p.method_id, p.method); kindOf[n] = p.method; const x = g[n] ||= [0, 0, 0]; x[0]++; x[1] += +p.amount_native; x[2] += +p.usd }))
      const rows: (string | number)[][] = Object.entries(g).map(([n, x]) => [n, x[0], M[kindOf[n] as Method]?.cur === 'USD' || isCL() ? usd(Math.round(x[1] * 100)) : 'Bs ' + num(x[1]), x[2]])
      const rf = N.reduce((a: number, n: any) => a + +n.total, 0); if (rf) rows.push(['Reintegros por devoluciones', N.length, '', -rf])
      return { cols: ['Método', 'Pagos', 'Monto en moneda original', 'Equivalente $'], money: [3], sum: [1, 3], rows } }
    case 'sucursal': { const g: Record<string, number[]> = {}; const nb = (id: string) => d?.branches?.find((b: any) => b.id === id)?.name || '—'
      S.forEach((s: any) => { const x = g[s.branch_id] ||= [0, 0, 0, 0, 0]; x[0]++; x[1] += +s.subtotal; x[2] += +s.total; x[3] += +s.subtotal - itemsCost(s.sale_items) })
      N.forEach((n: any) => { const x = g[n.branch_id] ||= [0, 0, 0, 0, 0]; x[1] -= +n.subtotal; x[2] -= +n.total; x[3] -= +n.subtotal - itemsCost(n.credit_note_items) })
      ;(d?.expenses || []).filter((e: any) => e.kind !== 'retiro').forEach((e: any) => { const x = g[e.branch_id] ||= [0, 0, 0, 0, 0]; x[4] += +e.usd })
      return { cols: ['Sucursal', 'Ventas', 'Ventas netas (sin IVA)', 'Total neto', 'Ganancia bruta', 'Gastos', 'Resultado'], money: [2, 3, 4, 5, 6], sum: [1, 2, 3, 4, 5, 6],
        rows: Object.entries(g).sort((a, b) => b[1][2] - a[1][2]).map(([id, x]) => [nb(id), x[0], x[1], x[2], x[3], -x[4], x[3] - x[4]]) } }
    case 'vendedor': { const g: Record<string, number[]> = {}; S.forEach((s: any) => { const x = g[s.user_id] ||= [0, 0]; x[0]++; x[1] += +s.total })
      return { cols: ['Vendedor', 'Ventas', 'Total', 'Ticket promedio'], money: [2, 3], sum: [1, 2], rows: Object.entries(g).sort((a, b) => b[1][1] - a[1][1]).map(([u, x]) => [uname(u), x[0], x[1], Math.round(x[1] / x[0])]) } }
    case 'libro': { const docs = [...S.map((s: any) => ({ t: s.created_at, tipo: 'Venta', x: s, it: s.sale_items, sg: 1 })), ...N.map((n: any) => ({ t: n.created_at, tipo: 'Nota de crédito', x: n, it: n.credit_note_items, sg: -1 }))].sort((a, b) => a.t.localeCompare(b.t))
      const cl = isCL()   // Chile no tiene IGTF: el libro va sin esa columna
      return { cols: ['Fecha', 'Tipo', 'Documento', 'Cliente', cfg().idShort, 'Exento', 'Base imponible', 'IVA', ...(cl ? [] : ['IGTF']), 'Total'], money: cl ? [5, 6, 7, 8] : [5, 6, 7, 8, 9], sum: cl ? [5, 6, 7, 8] : [5, 6, 7, 8, 9],
        rows: docs.map(({ t, tipo, x, it, sg }) => { const c = cust(x.customer_id); const ex = it.filter((i: any) => !+i.tax_rate).reduce((a: number, i: any) => a + Math.round(+i.price * +i.qty), 0)
          return [fdate(t), tipo, x.number, c?.name || 'Cliente general', idFmt(c?.doc) || '—', sg * ex, sg * (+x.subtotal - ex), sg * +x.iva, ...(cl ? [] : [sg * +(x.igtf || 0)]), sg * (+x.total + +(x.igtf || 0))] }) } }
    case 'utilidad': { const ventas = S.reduce((a: number, s: any) => a + +s.subtotal, 0) - N.reduce((a: number, n: any) => a + +n.subtotal, 0)
      const costo = S.reduce((a: number, s: any) => a + itemsCost(s.sale_items), 0) - N.reduce((a: number, n: any) => a + itemsCost(n.credit_note_items), 0)
      const by: Record<string, number> = {}; d.expenses.filter((e: any) => e.kind !== 'retiro').forEach((e: any) => by[e.category] = (by[e.category] || 0) + +e.usd); const tg = Object.values(by).reduce((a, b) => a + b, 0)
      return { cols: ['Concepto', 'Monto'], money: [1], sum: [], rows: [[isCL() ? 'Ventas netas (sin IVA)' : 'Ventas netas (sin IVA ni IGTF)', ventas], ['Costo de lo vendido', -costo], ['Ganancia bruta', ventas - costo], ...(d.expenses_blocked ? [['Gastos: no incluidos (la sección Gastos está bloqueada)', 0], ['UTILIDAD (sin gastos)', ventas - costo]] as (string | number)[][]
        : [...Object.entries(by).map(([c, v]) => ['Gasto: ' + c, -v] as (string | number)[]), ['Total gastos', -tg], ['UTILIDAD NETA', ventas - costo - tg]])] } }
    case 'gastos': return { cols: ['Fecha', 'Tipo', 'Categoría', 'Descripción', 'Registró', 'Monto $'], money: [5], sum: [5], rows: d.expenses.map((e: any) => [fdate(e.created_at), e.kind === 'retiro' ? 'Retiro' : 'Gasto', e.category, e.description, uname(e.user_id), +e.usd]) }
    case 'compras': return { cols: ['Fecha', 'Número', 'Proveedor', 'Factura', 'Estado', 'Total'], money: [5], sum: [5], rows: d.purchases.map((p: any) => [fdate(p.created_at), p.number, d.suppliers.find((s: any) => s.id === p.supplier_id)?.name || '—', p.supplier_doc || '—', p.status === 'pagada' ? 'Pagada' : 'Pendiente', +p.total]) }
    case 'fiscal': { const T: Record<string, string> = { boleta: 'Boleta', factura: 'Factura', nota_credito: 'Nota de crédito' }, E: Record<string, string> = { aceptado: 'Aceptado', pendiente: 'Pendiente', rechazado: 'Rechazado', anulado: 'Anulado' }
      const F = (d.fiscal || []) as any[]
      return { cols: ['Fecha', 'Tipo', 'Folio', ...(isCL() ? [] : ['Nº de control']), 'Venta o nota', 'Cliente', 'Total', 'Estado', 'Detalle'], money: [isCL() ? 5 : 6], sum: [isCL() ? 5 : 6],
        rows: F.map((f) => [fdate(f.created_at) + ' ' + ftime(f.created_at), T[f.doc_type] || f.doc_type, f.folio ?? '—', ...(isCL() ? [] : [f.control_number || '—']), f.origin || '—', f.customer || 'Consumidor final', Number(f.total) || 0,
          E[f.status] + (String(f.provider).startsWith('simulador') ? ' (prueba)' : ''), f.status === 'aceptado' ? (f.reason || '') : f.status === 'anulado' ? (f.reason || '') : (f.error || '') + (f.attempts > 1 ? ` · ${f.attempts} intentos` : '')]) } }
    case 'turnos': if (isCL()) return { cols: ['Cajero', 'Apertura', 'Cierre', 'Efectivo esperado', 'Contado', 'Diferencia', 'Cerrado por', 'Explicación'], money: [3, 4, 5], sum: [5],
      rows: d.shifts.map((s: any) => [uname(s.user_id), fdate(s.opened_at) + ' ' + ftime(s.opened_at), fdate(s.closed_at) + ' ' + ftime(s.closed_at), Math.round(+s.expected.usd * 100), Math.round(+s.counted.usd * 100), Math.round((+s.counted.usd - +s.expected.usd) * 100), uname(s.closed_by || s.user_id), s.note || '']) }
      return { cols: ['Cajero', 'Apertura', 'Cierre', 'Efectivo $ esperado', 'Contado $', 'Diferencia $', 'Efectivo Bs esperado', 'Contado Bs', 'Diferencia Bs', 'Cerrado por', 'Explicación'], money: [3, 4, 5], sum: [5, 8],
      rows: d.shifts.map((s: any) => [uname(s.user_id), fdate(s.opened_at) + ' ' + ftime(s.opened_at), fdate(s.closed_at) + ' ' + ftime(s.closed_at), Math.round(+s.expected.usd * 100), Math.round(+s.counted.usd * 100), Math.round((+s.counted.usd - +s.expected.usd) * 100),
        'Bs ' + num(+s.expected.ves), 'Bs ' + num(+s.counted.ves), +(+s.counted.ves - +s.expected.ves).toFixed(2), uname(s.closed_by || s.user_id), s.note || '']) }
    case 'descuentos': return { cols: ['Fecha', 'Documento', 'Vendedor', 'Cliente', 'Total sin descuento', 'Descuento', '%', 'Autorizado por'], money: [4, 5], sum: [4, 5], rows: S.filter((s: any) => +s.discount > 0).map((s: any) => [fdate(s.created_at), s.number, uname(s.user_id), cust(s.customer_id)?.name || 'Cliente general', +s.subtotal + +s.discount, +s.discount,
      (Math.round(+s.discount / (+s.subtotal + +s.discount) * 1000) / 10).toString().replace('.', ',') + '%', s.discount_auth ? uname(s.discount_auth) : '—']) }
    case 'inventario': return { cols: ['Código', 'Producto', 'Categoría', 'Existencia', 'Costo', 'Valor a costo', 'Precio detal', 'Valor a venta'], money: [4, 5, 6, 7], sum: [3, 5, 7],
      rows: (now?.products || []).filter((p: any) => p.active).map((p: any) => [p.code, p.name, p.category, +p.stock, p.cost, Math.round(+p.stock * p.cost), p.prices.detal || 0, Math.round(+p.stock * (p.prices.detal || 0))]) }
    case 'cobrar': return { cols: ['Cliente', cfg().idShort, 'Teléfono', 'Plazo', 'Saldo $', 'Por vencer', 'Vencido 1–30 días', '31–60', '61–90', 'Más de 90', ...(isCL() ? [] : ['Saldo Bs'])], money: [4, 5, 6, 7, 8, 9], sum: [4, 5, 6, 7, 8, 9],
      rows: (now?.customers || []).filter((c: any) => c.balance > 0).sort((a: any, b: any) => (b.d1_30 + b.d31_60 + b.d61_90 + b.d90) - (a.d1_30 + a.d31_60 + a.d61_90 + a.d90) || b.balance - a.balance)
        .map((c: any) => [c.name, idFmt(c.doc) || '—', c.phone || '—', c.credit_days ? c.credit_days + ' días' : 'sin plazo', c.balance, +c.por_vencer || 0, +c.d1_30 || 0, +c.d31_60 || 0, +c.d61_90 || 0, +c.d90 || 0, ...(isCL() ? [] : ['Bs ' + num(c.balance / 100 * rate)])]) }
    case 'proveedor': { const sname = (id: string) => d.suppliers.find((s: any) => s.id === id)?.name || '—'
      if (x.sup) { const g: Record<string, any> = {}
        // productos comprados a ese proveedor en el período (costo de las facturas)
        d.purchase_items.filter((i: any) => i.supplier_id === x.sup).forEach((i: any) => { const r = g[i.name] ||= [i.name, 0, 0, new Set(), 0]; r[1] += +i.qty; r[2] += Math.round(+i.qty * +i.cost); r[3].add(i.number) })
        return { cols: ['Producto', 'Unidades', 'Total comprado', 'Compras', 'Costo promedio'], money: [2, 4], sum: [1, 2], rows: Object.values(g).sort((a: any, b: any) => b[2] - a[2]).map((r: any) => [r[0], r[1], r[2], r[3].size, r[1] ? Math.round(r[2] / r[1]) : 0]) } }
      const g: Record<string, any> = {}; let all = 0
      d.purchases.forEach((p: any) => { const r = g[p.supplier_id || ''] ||= [0, 0, 0, '']; r[0]++; r[1] += +p.total; r[2] += Math.min(+p.total, +(p.paid || 0)); if (p.created_at > r[3]) r[3] = p.created_at; all += +p.total })
      const e = Object.entries(g).sort((a: any, b: any) => b[1][1] - a[1][1])
      return { cols: ['Proveedor', 'Compras', 'Total comprado', 'Pagado', 'Saldo', '% del total', 'Última compra'], money: [2, 3, 4], sum: [1, 2, 3, 4], keys: e.map(([id]) => id),
        rows: e.map(([id, r]: any) => [sname(id), r[0], r[1], r[2], r[1] - r[2], all ? (Math.round(r[1] / all * 1000) / 10).toLocaleString('es') + '%' : '—', fdate(r[3])]) } }
    case 'costos': { const g: Record<string, any> = {}
      // costos de las facturas de compra del período, en orden de fecha
      d.purchase_items.forEach((i: any) => { const c = +i.cost, r = g[i.product_id] ||= { n: i.name, k: new Set(), a: c, z: c, lo: c, hi: c }; r.k.add(i.number); r.z = c; r.lo = Math.min(r.lo, c); r.hi = Math.max(r.hi, c) })
      const v = (r: any) => r.a ? (r.z - r.a) / r.a * 100 : 0
      return { cols: ['Producto', 'Compras', 'Primer costo', 'Último costo', 'Mínimo', 'Máximo', 'Variación'], money: [2, 3, 4, 5], sum: [],
        rows: Object.values(g).sort((a: any, b: any) => v(b) - v(a) || a.n.localeCompare(b.n)).map((r: any) => [r.n, r.k.size, r.a, r.z, r.lo, r.hi, (v(r) > 0 ? '+' : '') + (Math.round(v(r) * 10) / 10).toLocaleString('es') + '%']) } }
    case 'rotacion': { const today = Date.now(), dd = (t: string | null) => t ? Math.floor((today - new Date(t).getTime()) / 864e5) : null
      const pr = new Map((now?.products || []).map((p: any) => [p.id, p])), B = ['0–30 días', '31–60 días', '61–90 días', 'Más de 90 días'], bq = [0, 0, 0, 0], bv = [0, 0, 0, 0]
      const ORD = ['Sin movimiento', 'Lento', 'Por agotarse', 'Sin existencia', 'Normal']
      const rows = (x.age || []).filter((a: any) => pr.has(a.id) && (+a.stock !== 0 || +a.sold90 > 0)).map((a: any) => { const p: any = pr.get(a.id), st = +a.stock, s30 = +a.sold30, ls = dd(a.last_sale)
        const days = s30 > 0 ? Math.round(st / (s30 / 30)) : null, age = dd(a.last_in || a.created_at) ?? 0, b = age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3, val = Math.round(Math.max(0, st) * (p.cost || 0))
        if (st > 0) { bq[b] += st; bv[b] += val }
        const est = st <= 0 ? 'Sin existencia' : ls === null || ls > 90 ? 'Sin movimiento' : days !== null && days <= 7 ? 'Por agotarse' : days === null || days > 90 ? 'Lento' : 'Normal'
        return [p.name, st, s30, +a.sold90, days === null ? '—' : days + ' días', a.last_sale ? fdate(a.last_sale) : 'nunca', a.last_in ? fdate(a.last_in) : '—', st > 0 ? B[b] : '—', est, val] })
      rows.sort((a: any, b: any) => ORD.indexOf(a[8]) - ORD.indexOf(b[8]) || b[9] - a[9] || String(a[0]).localeCompare(String(b[0])))
      const note = 'Antigüedad de la existencia según la última entrada' + (bv.some(Boolean) ? ' (valor a último costo)' : '') + ': ' + B.map((n, i) => `${n}: ${Math.round(bq[i] * 1000) / 1000} unidades` + (bv.some(Boolean) ? ` · ${usd(bv[i])}` : '')).join('  |  ')
        + '. Sin movimiento: más de 90 días sin vender. Por agotarse: alcanza para 7 días o menos al ritmo de los últimos 30.'
      return { cols: ['Producto', 'Existencia', 'Vendido 30 días', 'Vendido 90 días', 'Días de inventario', 'Última venta', 'Última entrada', 'Antigüedad', 'Estado', 'Valor a último costo'], money: [9], sum: [1, 2, 3, 9], rows, note } }
    case 'pagar': { const today = new Date().toLocaleDateString('en-CA'), day = (s: string) => Math.floor((new Date(today + 'T12:00').getTime() - new Date(s + 'T12:00').getTime()) / 864e5)
      const g: Record<string, any> = {}
      for (const p of now?.payables || []) { const k = p.suppliers?.name || '—', b = Number(p.total) - Number(p.paid || 0), late = p.due_date ? day(p.due_date) : 0
        const x = g[k] ||= [k, idFmt(p.suppliers?.rif) || '—', p.suppliers?.credit_days ? p.suppliers.credit_days + ' días' : 'al contado', 0, 0, 0, 0, 0, 0, 0]
        x[3]++; x[4] += b; x[late <= 0 ? 5 : late <= 30 ? 6 : late <= 60 ? 7 : late <= 90 ? 8 : 9] += b }
      return { cols: ['Proveedor', cfg().idShort, 'Plazo', 'Facturas', 'Saldo', 'Por vencer', 'Vencido 1–30 días', '31–60', '61–90', 'Más de 90'], money: [4, 5, 6, 7, 8, 9], sum: [3, 4, 5, 6, 7, 8, 9],
        rows: Object.values(g).sort((a: any, b: any) => (b[6] + b[7] + b[8] + b[9]) - (a[6] + a[7] + a[8] + a[9]) || b[4] - a[4]) } }
  }
  return { cols: [], money: [], sum: [], rows: [] }
}

export default function Reportes() {
  const { me } = useSession(); const co = me!.company!; const toast = useToast(); const costs = can(me, 'todo')
  const today = day(new Date()); const first = (() => { const x = new Date(); x.setDate(1); return day(x) })()
  const [k, setK] = useState('dia'); const [from, setFrom] = useState(first); const [to, setTo] = useState(today)
  const noRange = LIST.find((x) => x[0] === k)![2]
  const { data, error } = useLoad(() => load(from, to), [from, to]); const { data: now } = useLoad(loadNow, [])
  const rng = (r: string) => { const d = new Date(); setTo(day(d)); if (r === 'hoy') setFrom(day(d)); else if (r === 'mes') { d.setDate(1); setFrom(day(d)) } else { d.setDate(d.getDate() - 29); setFrom(day(d)) } }
  // sucursal elegida: el reporte considera solo sus documentos y, en inventario, la existencia de sus bodegas
  const [br, setBr] = useState(''); const branches = (data?.branches || []).filter((b: any) => b.active || b.id === br), multi = branches.length > 1
  const inBr = (x: any) => !br || x.branch_id === br
  const fdata = data && br ? { ...data, sales: data.sales.filter(inBr), credits: data.credits.filter(inBr), purchases: data.purchases.filter(inBr), expenses: data.expenses.filter(inBr), shifts: data.shifts.filter(inBr), fiscal: (data.fiscal || []).filter(inBr) } : data
  const fnow = now && br ? (() => { const whs = new Set(now.warehouses.filter((w: any) => w.branch_id === br).map((w: any) => w.id)); const q: Record<string, number> = {}
    now.stock.forEach((x: any) => { if (whs.has(x.warehouse_id)) q[x.product_id] = (q[x.product_id] || 0) + Number(x.qty) }); return { ...now, products: now.products.map((p: any) => ({ ...p, stock: q[p.id] || 0 })) } })() : now
  const [sup, setSup] = useState(''); const { data: age } = useLoad(() => k === 'rotacion' ? rpc<any[]>('report_stock_age', { p_branch: br || null }) : Promise.resolve(null), [k, br])
  // período anterior del mismo largo, para la comparación
  const span = Math.round((new Date(to + 'T12:00').getTime() - new Date(from + 'T12:00').getTime()) / 864e5) + 1
  const pto = day(new Date(new Date(from + 'T12:00').getTime() - 864e5)), pfrom = day(new Date(new Date(from + 'T12:00').getTime() - span * 864e5))
  const { data: prev } = useLoad(() => load(pfrom, pto), [pfrom, pto])
  const ready = (noRange ? !!now : !!data) && (k !== 'rotacion' || !!age)
  const full = ready ? build(k, k === 'sucursal' ? data : fdata, fnow, co.rate, { sup: k === 'proveedor' && costs ? sup : '', age: age || [] }) : null
  // sin permiso de costos (supervisor): se quitan las columnas de costo y ganancia (el servidor ya los entrega en cero)
  const rep: Rep | null = full && !costs ? (() => { const keep = full.cols.map((c, i) => i === 0 || !/costo|ganancia|resultado/i.test(c)), idx = keep.map((x, i) => (x ? i : -1)).filter((i) => i >= 0)
    const nx = (l: number[]) => l.filter((i) => keep[i]).map((i) => idx.indexOf(i))
    return { ...full, cols: idx.map((i) => full.cols[i]), money: nx(full.money), sum: nx(full.sum), rows: full.rows.map((r) => idx.map((i) => r[i])) } })() : full
  const brName = br ? branches.find((b: any) => b.id === br)?.name : ''
  const tot = rep ? rep.cols.map((_, i) => i === 0 ? 'Total' : rep.sum.includes(i) ? rep.rows.reduce((a, r) => a + (typeof r[i] === 'number' ? (r[i] as number) : 0), 0) : '') : []
  const cell = (v: string | number, i: number) => rep!.money.includes(i) && typeof v === 'number' ? usd(v) : typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : v
  const supName = k === 'proveedor' && sup && costs ? data?.suppliers.find((s: any) => s.id === sup)?.name || '' : ''
  const title = LIST.find((x) => x[0] === k)![1] + (supName ? ' · ' + supName : '') + (brName && k !== 'sucursal' && k !== 'cobrar' ? ' · ' + brName : '')
  // comparación con el período anterior (misma sucursal)
  const kp = (d: any) => { if (!d) return null; const S = d.sales.filter(inBr), N = d.credits.filter(inBr), ic = (it: any[]) => it.reduce((a, i) => a + Number(i.cost) * Number(i.qty), 0)
    const net = S.reduce((a: number, s: any) => a + +s.total, 0) - N.reduce((a: number, n: any) => a + +n.total, 0)
    return { net, n: S.length, tk: S.length ? net / S.length : 0, gp: S.reduce((a: number, s: any) => a + +s.subtotal - ic(s.sale_items), 0) - N.reduce((a: number, n: any) => a + +n.subtotal - ic(n.credit_note_items), 0),
      ex: d.expenses.filter(inBr).filter((e: any) => e.kind !== 'retiro').reduce((a: number, e: any) => a + +e.usd, 0), pu: d.purchases.filter(inBr).reduce((a: number, p: any) => a + +p.total, 0) } }
  const cur = noRange || k === 'sucursal' ? null : kp(data), pre = cur ? kp(prev) : null
  const cmp: [string, keyof NonNullable<typeof cur>, boolean, number][] = [['Ventas netas', 'net', true, 1], ['Ventas', 'n', false, 1], ['Ticket promedio', 'tk', true, 1],
    ...(costs ? [['Ganancia bruta', 'gp', true, 1] as [string, 'gp', boolean, number]] : []), ...(data?.expenses_blocked ? [] : [['Gastos', 'ex', true, -1] as [string, 'ex', boolean, number]]), ...(canSee(me, 'compras') ? [['Compras', 'pu', true, 0] as [string, 'pu', boolean, number]] : [])]
  const delta = (a: number, b: number) => b ? Math.round((a - b) / Math.abs(b) * 1000) / 10 : null
  const csv = async () => { if (!rep) return; const fmt = (v: any, i: number) => rep.money.includes(i) && typeof v === 'number' ? (v / 100).toFixed(2).replace('.', ',') : v
    downloadCsv(`${title} ${co.name} ${noRange ? today : from + ' a ' + to}`, [rep.cols, ...rep.rows.map((r) => r.map(fmt)), ...(rep.sum.length ? [tot.map(fmt)] : [])]); await logExport(`el reporte ${title} a Excel (CSV)`, rep.rows.length); toast('Descargando ' + title) }
  return <>
    <div className="chips" style={{ marginBottom: 12, flexWrap: 'wrap' }}>{LIST.filter(([id]) => (!['compras', 'proveedor'].includes(id) || canSee(me, 'compras')) && (id !== 'costos' || (costs && canSee(me, 'compras'))) && (id !== 'pagar' || (costs && canSee(me, 'compras'))) && (id !== 'gastos' || canSee(me, 'gastos')) && (id !== 'fiscal' || !!co.fiscal_provider) && (id !== 'sucursal' || multi) && (costs || !['utilidad', 'inventario'].includes(id))).map(([id, n]) => <button key={id} className={'chip' + (k === id ? ' on' : '')} onClick={() => { setK(id); setSup('') }}>{n}</button>)}</div>
    <div className="tools">{noRange ? <span className="note">Este reporte muestra la situación actual.</span> : <>
      <div className="field"><label htmlFor="rf">Desde</label><input className="inp" id="rf" type="date" value={from} onChange={(e) => { if (e.target.value) { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value) } }} /></div>
      <div className="field"><label htmlFor="rt">Hasta</label><input className="inp" id="rt" type="date" value={to} onChange={(e) => { if (e.target.value) { setTo(e.target.value); if (e.target.value < from) setFrom(e.target.value) } }} /></div>
      <div className="chips" style={{ alignSelf: 'end' }}>{[['hoy', 'Hoy'], ['mes', 'Este mes'], ['30', '30 días']].map(([r, n]) => <button key={r} className="chip" onClick={() => rng(r)}>{n}</button>)}</div></>}
      {multi && k !== 'sucursal' && k !== 'cobrar' && <div className="field"><label htmlFor="rb">Sucursal</label><select className="inp" id="rb" value={br} onChange={(e) => setBr(e.target.value)}><option value="">Todas</option>{branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>}
      <span style={{ marginLeft: 'auto', alignSelf: 'end', display: 'flex', gap: 8 }}><button className="btn" onClick={csv} disabled={!rep}>Descargar Excel (CSV)</button><button className="btn ghost" onClick={() => { logExport(`el reporte ${title} en PDF / impresión`, rep?.rows.length); try { window.print() } catch { toast('La impresión no está disponible') } }}>Imprimir</button></span></div>
    {cur && <div className="panel cmp" id="cmp" style={{ marginBottom: 12 }}><p className="note" style={{ marginTop: 0 }}>Comparado con el período anterior del mismo largo: {fdate(pfrom + 'T12:00')} al {fdate(pto + 'T12:00')}{brName ? ' · ' + brName : ''}</p>
      <div className="kpis">{cmp.map(([n, f, money, sign]) => { const a = cur[f], b = pre ? pre[f] : 0, dl = pre ? delta(a, b) : null
        return <div className="kpi" key={f}><small>{n}</small><span className="num">{money ? usd(Math.round(a)) : a}</span><em>{!pre ? 'cargando…' : <><b className={dl === null || !sign || dl === 0 ? '' : (dl > 0) === (sign > 0) ? 'up' : 'down'}>{dl === null ? (a ? 'sin datos en el período anterior' : 'igual: sin datos') : (dl > 0 ? '▲ +' : dl < 0 ? '▼ ' : '') + dl.toLocaleString('es') + '%'}</b>{dl !== null && <> · antes {money ? usd(Math.round(b)) : b}</>}</>}</em></div> })}</div></div>}
    {k === 'proveedor' && sup && costs && <button className="btn sm ghost" style={{ marginBottom: 8 }} onClick={() => setSup('')}>← Todos los proveedores</button>}
    {!rep ? <Loading error={error} /> : <div className="panel inv-doc" style={{ background: 'var(--card)', color: 'var(--ink)' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>{co.logo_path && <img className="doc-logo" onError={(e) => { e.currentTarget.style.display = 'none' }} style={{ maxHeight: 44 }} src={logoUrl(co.logo_path)} alt="" />}<h3 style={{ margin: 0 }}>{title} · {co.name}</h3></div><p className="note" style={{ marginBottom: 8 }}>{noRange ? 'Al ' + fdate(Date.now()) : `Del ${from.split('-').reverse().join('/')} al ${to.split('-').reverse().join('/')}`} · {isCL() ? 'montos en pesos' : <>montos en dólares, tasa actual Bs {num(co.rate)}</>}</p>
      {rep.note && <p className="note" id="rnote" style={{ marginBottom: 8 }}>{rep.note}</p>}
      <div className="scroll"><table><thead><tr>{rep.cols.map((c, i) => <th key={i} className={i ? 'r' : ''}>{c}</th>)}</tr></thead><tbody>
        {rep.rows.map((r, j) => <tr key={j} className={rep.keys && costs ? 'link' : ''} title={rep.keys && costs ? 'Ver los productos comprados a este proveedor' : undefined} onClick={rep.keys && costs ? () => setSup(rep.keys![j]) : undefined}>{r.map((v, i) => <td key={i} className={i ? 'r' : ''}>{cell(v, i)}</td>)}</tr>)}
        {!rep.rows.length && <tr><td colSpan={rep.cols.length} className="empty">{noRange ? 'No hay datos para mostrar.' : 'No hay datos en este periodo.'}</td></tr>}
        {rep.rows.length > 0 && rep.sum.length > 0 && <tr>{tot.map((v, i) => <td key={i} className={i ? 'r' : ''}><b>{typeof v === 'number' ? cell(v, i) : v}</b></td>)}</tr>}</tbody></table></div></div>}
  </>
}
