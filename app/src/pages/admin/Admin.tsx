import { fiscalMissing, cashTol } from '../../lib/country'
import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { num, fdate, ftime, usd } from '../../lib/format'
import { Modal, useToast, useLoad, Loading } from '../../ui/kit'
import { fetchAll } from '../../lib/data'
import { canSee } from '../../lib/menus'

/** Tasa del día: el administrador la cambia; el vendedor solo la consulta. */
export function RateModal({ onClose }: { onClose: () => void }) {
  const { me, refresh } = useSession(); const toast = useToast(); const c = me!.company!; const auto = c.rate_auto !== false
  const [v, setV] = useState(String(c.rate || '')); const [busy, setBusy] = useState(false); const [manual, setManual] = useState(!auto)
  const run = async (fn: () => Promise<any>, ok: string) => { setBusy(true); try { await fn(); await refresh(); toast(ok); onClose() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  const save = () => { const r = parseFloat(v.replace(',', '.')); if (!(r > 0)) return toast('Escribe una tasa válida'); run(() => rpc('set_rate', { p_rate: r }), 'Tasa guardada a mano') }
  return <Modal title="Tasa del día" onClose={onClose}>
    <div className="kpi hi"><small>{auto ? 'Tasa oficial BCV (automática)' : 'Tasa puesta a mano'}</small><span className="num">Bs {num(c.rate)}</span><em>por dólar{c.rate_at ? ' · actualizada ' + fdate(c.rate_at) + ' ' + ftime(c.rate_at) : ''}</em></div>
    {me!.role !== 'admin' ? <p className="note">Solo el administrador puede cambiarla.</p>
      : auto && !manual ? <>
        <p className="note" style={{ margin: 0 }}>El sistema revisa la tasa oficial del BCV cada 30 minutos y la actualiza sola.</p>
        <button className="btn ghost" onClick={() => setManual(true)}>Poner la tasa a mano</button></>
      : <>
        <div className="field"><label htmlFor="rv">Bolívares por dólar</label><input id="rv" type="number" step="0.01" min="0" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></div>
        {auto && <p className="note" style={{ margin: 0 }}>Al guardarla a mano, la actualización automática queda desactivada hasta que la vuelvas a activar.</p>}
        <button className="btn big" onClick={save} disabled={busy}>Guardar tasa a mano</button>
        <button className="btn ghost" disabled={busy} onClick={() => auto ? setManual(false) : run(() => rpc('set_rate_auto', { p_on: true }), 'Tasa automática del BCV activada')}>{auto ? 'Cancelar' : 'Volver a la tasa automática del BCV'}</button></>}
  </Modal>
}

/** Inicio del administrador: alertas de lo que hay que atender, indicadores, 14 días y más vendidos. */
async function loadInicio() {
  // desde el día 1 del mes anterior (para comparar el mes con los mismos días del mes anterior), y al menos 30 días
  const since = new Date(); since.setDate(since.getDate() - 30); since.setHours(0, 0, 0, 0); const pm1 = new Date(); pm1.setDate(1); pm1.setMonth(pm1.getMonth() - 1); pm1.setHours(0, 0, 0, 0); if (pm1 < since) since.setTime(pm1.getTime()); const wk = new Date(Date.now() - 7 * 864e5).toISOString()
  const [sales, ncs, unv, shifts, prods, bal, custs, pend, fis, late, odue, pay, ocl, brs] = await Promise.all([
    fetchAll(() => sb.from('sales').select('created_at,branch_id,total,sale_items(name,qty,price)').gte('created_at', since.toISOString())),
    fetchAll(() => sb.from('credit_notes').select('created_at,branch_id,total,credit_note_items(name,qty,price)').gte('created_at', since.toISOString())),
    sb.from('payments').select('id,sales!inner(created_at)', { count: 'exact', head: true }).in('method', ['pm', 'zelle', 'pos']).eq('verified', false).gte('sales.created_at', wk),
    sb.from('shifts').select('status,opened_at,closed_at,expected,counted').or(`status.eq.abierto,closed_at.gte.${wk}`),
    sb.from('products').select('id,stock,min_stock,active'), rpc<any[]>('customer_balances'), sb.from('customers').select('id,credit_limit'),
    sb.from('purchases').select('total,paid').neq('status', 'pagada'),
    sb.from('fiscal_documents').select('status,created_at').in('status', ['rechazado', 'pendiente']).limit(500),
    sb.from('sales').select('id', { count: 'exact', head: true }).gte('delay_hours', 24).gte('received_at', wk),
    rpc<{ overdue: number }[]>('customer_overdues').catch(() => []),
    sb.from('purchases').select('total,paid,due_date').neq('status', 'pagada').not('due_date', 'is', null),
    sb.from('purchase_orders').select('id', { count: 'exact', head: true }).in('status', ['abierta', 'parcial']).lt('expected_date', new Date().toLocaleDateString('en-CA')),
    sb.from('branches').select('id,name,is_main').eq('active', true).order('is_main', { ascending: false }).order('name'),
  ])
  // con varias sucursales, el aviso de existencia baja se da por la bodega de venta (principal) de cada sucursal
  const whs = ((await sb.from('warehouses').select('id,branches!inner(name,is_main,active)').eq('is_main', true).eq('branches.active', true)).data || []) as any[]
  const ws = whs.length > 1 ? await fetchAll<{ product_id: string; warehouse_id: string; qty: number }>(() => sb.from('product_stock').select('product_id,warehouse_id,qty').in('warehouse_id', whs.map((w) => w.id))) : []
  return { brs: (brs.data || []) as { id: string; name: string }[], ocl: ocl.count || 0, pay: (pay.data || []) as any[], odue: odue as { overdue: number }[], whs, ws, fis: (fis.data || []) as any[], sales, ncs, unv: unv.count || 0, late: late.count || 0, shifts: (shifts.data || []) as any[], prods: (prods.data || []) as any[], bal: new Map(bal.map((x) => [x.customer_id, Number(x.balance)])), custs: (custs.data || []) as any[], pend: (pend.data || []) as any[] }
}

export function AdminInicio({ onRate, go }: { onRate: () => void; go: (v: string) => void }) {
  const { me } = useSession(); const c = me!.company!
  const { data, error } = useLoad(loadInicio, [c.rate_at]); const [br, setBr] = useState('')
  if (!data) return <Loading error={error} />
  // sucursal elegida: filtra lo vendido, el gráfico y los más vendidos
  const inBr = (x: any) => !br || x.branch_id === br, S = data.sales.filter(inBr), NC = data.ncs.filter(inBr)
  const now = new Date(), dk = (t: string | Date) => new Date(t).toDateString()
  const net = (f: (t: string) => boolean) => S.filter((s: any) => f(s.created_at)).reduce((a: number, s: any) => a + +s.total, 0) - NC.filter((n: any) => f(n.created_at)).reduce((a: number, n: any) => a + +n.total, 0)
  const isMonth = (t: string) => new Date(t).getMonth() === now.getMonth() && new Date(t).getFullYear() === now.getFullYear()
  const today = net((t) => dk(t) === dk(now)), month = net(isMonth), nToday = S.filter((s: any) => dk(s.created_at) === dk(now)).length
  // comparaciones: hoy contra el mismo día de la semana pasada; el mes contra los mismos días del mes anterior
  const lw = new Date(now.getTime() - 7 * 864e5), lastWeek = net((t) => dk(t) === dk(lw))
  const pm = new Date(now.getFullYear(), now.getMonth() - 1, 1), prevMonth = net((t) => { const d = new Date(t); return d.getMonth() === pm.getMonth() && d.getFullYear() === pm.getFullYear() && d.getDate() <= now.getDate() })
  const vs = (a: number, b: number, what: string) => { if (!b) return <>{what}: {a ? 'sin ventas' : '—'}</>; const p = Math.round((a - b) / Math.abs(b) * 1000) / 10
    return <><b className={p > 0 ? 'up' : p < 0 ? 'down' : ''}>{p > 0 ? '▲ +' : p < 0 ? '▼ ' : ''}{p.toLocaleString('es')}%</b> {what} ({usd(b)})</> }
  const recv = [...data.bal.values()].reduce((a, b) => a + Math.max(0, b), 0), payable = data.pend.reduce((a, p) => a + +p.total - +(p.paid || 0), 0)
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (13 - i)); const w = new Date(d); w.setDate(w.getDate() - 7); return { d, v: net((t) => dk(t) === dk(d)), r: net((t) => dk(t) === dk(w)) } }); const mx = Math.max(1, ...days.map((x) => Math.max(x.v, x.r)))
  const top: Record<string, number> = {}; S.filter((s: any) => isMonth(s.created_at)).forEach((s: any) => s.sale_items.forEach((i: any) => top[i.name] = (top[i.name] || 0) + Math.round(+i.qty * +i.price)))
  NC.filter((n: any) => isMonth(n.created_at)).forEach((n: any) => n.credit_note_items.forEach((i: any) => top[i.name] = (top[i.name] || 0) - Math.round(+i.qty * +i.price)))
  const tl = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 5), tm = Math.max(1, tl[0]?.[1] || 1)
  const A: [string, string, string, () => void][] = []
  if (c.country !== 'CL' && c.rate_auto === false && (!c.rate_at || dk(c.rate_at) !== dk(now))) A.push(['tag', c.rate ? 'La tasa está puesta a mano y no se ha actualizado hoy' : 'Configura la tasa BCV para empezar a vender', 'Actualizar tasa', onRate])
  const rej = data.fis.filter((x) => x.status === 'rechazado').length, pen = data.fis.filter((x) => x.status === 'pendiente' && Date.now() - new Date(x.created_at).getTime() > 10 * 60000).length
  const fm = c.fiscal_provider ? fiscalMissing(c) : []
  if (fm.length) A.push(['red', `Faltan datos fiscales (${fm.join(', ')}): las boletas y facturas se rechazarán hasta completarlos`, 'Completar', () => go('config')])
  if (rej) A.push(['red', `${rej} documento${rej > 1 ? 's' : ''} fiscal${rej > 1 ? 'es' : ''} rechazado${rej > 1 ? 's' : ''}: revisa los datos y reintenta`, 'Ver ventas', () => go('ventas')])
  if (pen) A.push(['tag', `${pen} documento${pen > 1 ? 's' : ''} fiscal${pen > 1 ? 'es' : ''} pendiente${pen > 1 ? 's' : ''} de emitir hace más de 10 minutos`, 'Ver ventas', () => go('ventas')])
  if (data.late) A.push(['red', `${data.late} venta${data.late > 1 ? 's llegaron' : ' llegó'} con más de 24 horas de atraso en los últimos 7 días: un equipo estuvo sin internet y sus documentos fiscales se emitieron tarde`, 'Ver ventas', () => go('ventas')])
  if (data.unv) A.push(['pri', `${data.unv} pago${data.unv > 1 ? 's' : ''} con referencia por verificar contra el banco`, 'Ir a conciliación', () => go('caja')])
  const dif = data.shifts.filter((s) => s.status === 'cerrado' && s.counted && (Math.abs(+s.counted.usd - +s.expected.usd) >= cashTol() || Math.abs(+s.counted.ves - +s.expected.ves) >= 0.01)).length
  { const today = new Date().toLocaleDateString('en-CA'), in7 = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA'), b = (x: any) => Number(x.total) - Number(x.paid || 0)
    const vl = data.pay.filter((x) => x.due_date < today), vs = data.pay.filter((x) => x.due_date >= today && x.due_date <= in7)
    if (vl.length) A.push(['red', `${vl.length} compra${vl.length > 1 ? 's' : ''} a proveedores vencida${vl.length > 1 ? 's' : ''} por ${usd(vl.reduce((a, x) => a + b(x), 0))}`, 'Ver compras', () => go('compras')])
    if (vs.length) A.push(['tag', `${vs.length} compra${vs.length > 1 ? 's vencen' : ' vence'} en los próximos 7 días (${usd(vs.reduce((a, x) => a + b(x), 0))})`, 'Ver compras', () => go('compras')]) }
  if (data.ocl) A.push(['tag', `${data.ocl} orden${data.ocl > 1 ? 'es' : ''} de compra atrasada${data.ocl > 1 ? 's' : ''}: la fecha de entrega pasó y falta mercancía por recibir`, 'Ver compras', () => go('compras')])
  if (data.odue.length) A.push(['red', `${data.odue.length} cliente${data.odue.length > 1 ? 's tienen' : ' tiene'} deuda vencida por ${usd(data.odue.reduce((a, x) => a + Number(x.overdue), 0))}`, 'Ver clientes', () => go('clientes')])
  if (dif) A.push(['red', `${dif} turno${dif > 1 ? 's' : ''} ${dif > 1 ? 'cerraron' : 'cerró'} con diferencia en los últimos 7 días`, 'Ver turnos', () => go('caja')])
  const old = data.shifts.filter((s) => s.status === 'abierto' && Date.now() - new Date(s.opened_at).getTime() > 12 * 36e5).length
  if (old) A.push(['red', `${old} turno${old > 1 ? 's llevan' : ' lleva'} más de 12 horas abierto${old > 1 ? 's' : ''}`, 'Ver turnos', () => go('caja')])
  const act = data.prods.filter((p) => p.active)
  const stockAlert = (q: (p: any) => number, where: string) => { const out = act.filter((p) => q(p) <= 0).length, low = act.filter((p) => q(p) > 0 && q(p) <= +p.min_stock).length
    if (out || low) A.push(['red', where + [out && `${out} agotado${out > 1 ? "s" : ""}`, low && `${low} por agotarse`].filter(Boolean).join(' y '), 'Ver inventario', () => go('inventario')]) }
  if (data.whs.length > 1) {
    const m = new Map(data.ws.map((x) => [x.product_id + ':' + x.warehouse_id, Number(x.qty)]))
    ;[...data.whs].sort((a, b) => Number(b.branches.is_main) - Number(a.branches.is_main)).forEach((w) => stockAlert((p) => m.get(p.id + ':' + w.id) || 0, w.branches.name + ': '))
  } else stockAlert((p) => +p.stock, '')
  const over = data.custs.filter((k) => +k.credit_limit > 0 && (data.bal.get(k.id) || 0) > +k.credit_limit).length
  if (over) A.push(['red', `${over} clientes pasaron su límite de crédito`, 'Ver clientes', () => go('clientes')])
  if (data.pend.length) A.push(['tag', `${data.pend.length} compra${data.pend.length > 1 ? 's' : ''} con saldo por pagar a proveedores (${usd(payable)})`, 'Ver compras', () => go('compras')])
  return <>
    {A.length ? <div className="panel" style={{ marginBottom: 16 }}><h3>Para atender hoy</h3><div className="blist">{A.map((a, i) => <div key={i} className="mh" style={{ gap: 10, flexWrap: 'wrap' }}><span><span className={'badge ' + a[0]}>!</span> {a[1]}</span><button className="btn sm ghost" onClick={a[3]}>{a[2]}</button></div>)}</div></div>
      : <div className="pstat okk" style={{ marginBottom: 16 }}>Todo en orden: no hay pendientes que atender hoy.</div>}
    {data.brs.length > 1 && <div className="tools" style={{ marginBottom: 12 }}><div className="field"><label htmlFor="ib">Sucursal</label><select className="inp" id="ib" value={br} onChange={(e) => setBr(e.target.value)}><option value="">Todas</option>{data.brs.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div></div>}
    <div className="kpis"><div className="kpi hi"><small>Vendido hoy (neto)</small><span className="num">{usd(today)}</span><em>{nToday} venta{nToday === 1 ? '' : 's'}{c.country !== 'CL' && <> · Bs {num(today / 100 * c.rate)}</>}</em><em className="vs" id="vs-hoy">{vs(today, lastWeek, 'vs. el ' + lw.toLocaleDateString('es', { weekday: 'long' }) + ' pasado')}</em></div>
      <div className="kpi"><small>Vendido este mes</small><span className="num">{usd(month)}</span><em>neto de devoluciones</em><em className="vs" id="vs-mes">{vs(month, prevMonth, 'vs. los mismos días del mes anterior')}</em></div>
      <div className="kpi"><small>Cuentas por cobrar</small><span className="num">{usd(recv)}</span><em>ventas a crédito{br ? ' · todas las sucursales' : ''}</em></div>
      {canSee(me, 'compras') && <div className="kpi"><small>Cuentas por pagar</small><span className="num">{usd(payable)}</span><em>compras pendientes{br ? ' · todas las sucursales' : ''}</em></div>}</div>
    <div className="cols"><div className="panel"><h3>Ventas de los últimos 14 días</h3><div className="bars">{days.map((x, i) => <div key={i} className={i === 13 ? 'today' : ''} style={{ height: Math.max(0, x.v) / mx * 100 + '%' }} title={`${fdate(x.d)}: ${usd(x.v)} · semana anterior ${usd(x.r)}`}>{x.r > 0 && <i className="ref" style={{ bottom: Math.max(0, x.r) / mx * 160 + 'px' }} />}<span>{i % 2 === 1 || i === 13 ? x.d.getDate() : ''}</span></div>)}</div><p className="note" style={{ marginTop: 28 }}>Hoy en amarillo. La raya marca lo vendido el mismo día de la semana anterior. Pasa el cursor por una barra para ver los montos.</p></div>
      <div className="panel"><h3>Más vendidos del mes</h3><div className="blist">{tl.map(([n, v]) => <div className="brow" key={n}><span>{n}</span><b className="r">{usd(v)}</b><i><b style={{ width: Math.max(0, v) / tm * 100 + '%' }} /></i></div>)}{!tl.length && <p className="empty">Sin ventas este mes.</p>}</div></div></div>
  </>
}

export function Pendiente({ what }: { what: string }) {
  return <div className="panel" style={{ maxWidth: 620 }}><h3>{what}: en construcción</h3><p className="note">Esta sección llega en la próxima entrega. La lógica ya está lista en el servidor; falta conectar la pantalla.</p></div>
}
