import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { usd, fdate } from '../../lib/format'
import { useLoad, Loading, Modal, Field, useToast } from '../../ui/kit'
import { cfg, idFmt, isCL } from '../../lib/country'
import { logoUrl } from '../../lib/logo'

// Órdenes de compra con recepción parcial (migración 036). `data` es lo que carga Compras (proveedores, productos, bodegas).
const num = (x: any) => Number(x || 0), qtxt = (x: any) => String(Number(x)).replace('.', ',')
const today = () => new Date().toLocaleDateString('en-CA')
const ST: Record<string, [string, string]> = { abierta: ['tag', 'Abierta'], parcial: ['pri', 'Recibida en parte'], recibida: ['ok', 'Recibida'], cerrada: ['tag', 'Cerrada con faltante'], anulada: ['tag', 'Anulada'] }
export const orderLate = (o: any) => ['abierta', 'parcial'].includes(o.status) && o.expected_date && o.expected_date < today()

async function loadOrders() {
  const [o, pu] = await Promise.all([
    sb.from('purchase_orders').select('id,number,supplier_id,warehouse_id,expected_date,note,status,close_reason,total,created_at,profiles(name),purchase_order_items(id,product_id,name,qty,received,cost)').order('created_at', { ascending: false }).limit(300),
    sb.from('purchases').select('id,number,order_id,supplier_doc,total,status,created_at').not('order_id', 'is', null).order('created_at'),
  ])
  if (o.error) throw new Error(o.error.message)
  return { orders: o.data as any[], recs: (pu.data || []) as any[] }
}

export default function Ordenes({ data, onChanged }: { data: any; onChanged: () => void }) {
  const toast = useToast(); const { data: od, error, reload } = useLoad(loadOrders, [])
  const [form, setForm] = useState<any | 'new' | null>(null); const [view, setView] = useState<string | null>(null); const [f, setF] = useState<'pend' | 'todas'>('pend')
  if (!od) return <Loading error={error} />
  const sname = (id: string) => data.suppliers.find((s: any) => s.id === id)?.name || '—'
  const open = od.orders.filter((o) => ['abierta', 'parcial'].includes(o.status)), late = open.filter(orderLate)
  const shown = f === 'pend' ? open : od.orders, cur = od.orders.find((o) => o.id === view)
  const done = () => { reload(); onChanged() }
  return <div className="panel"><div className="mh"><h3 style={{ margin: 0 }}>Órdenes de compra</h3><button className="btn sm" onClick={() => data.suppliers.length ? setForm('new') : toast('Primero registra un proveedor')}>+ Orden de compra</button></div>
    <p className="note">La orden no mueve el inventario ni crea deuda: eso ocurre al recibir la mercancía, que genera una compra con lo que llegó.</p>
    <div className="chips"><button className={'chip' + (f === 'pend' ? ' on' : '')} onClick={() => setF('pend')}>Por recibir ({open.length}){late.length ? ` · ${late.length} atrasada${late.length > 1 ? 's' : ''}` : ''}</button><button className={'chip' + (f === 'todas' ? ' on' : '')} onClick={() => setF('todas')}>Todas</button></div>
    <div className="scroll"><table><thead><tr><th>Número</th><th>Proveedor</th><th>Entrega</th><th className="r">Total</th><th>Avance</th><th>Estado</th></tr></thead><tbody>
      {shown.map((o) => { const it = o.purchase_order_items as any[], q = it.reduce((a, x) => a + num(x.qty), 0), r = it.reduce((a, x) => a + num(x.received), 0)
        return <tr key={o.id} className="click" onClick={() => setView(o.id)}><td><b>{o.number}</b><br /><span className="sub">{fdate(o.created_at)}</span></td><td>{sname(o.supplier_id)}</td>
          <td className="sub">{o.expected_date ? fdate(o.expected_date + 'T12:00') : '—'}</td><td className="r"><b>{usd(num(o.total))}</b></td><td className="sub">{qtxt(r)} de {qtxt(q)} recibidos</td>
          <td>{orderLate(o) ? <span className="badge red">Atrasada</span> : <span className={'badge ' + ST[o.status][0]}>{ST[o.status][1]}</span>}</td></tr> })}
      {!shown.length && <tr><td colSpan={6} className="empty">{od.orders.length ? 'No hay órdenes por recibir.' : 'Aún no hay órdenes de compra.'}</td></tr>}</tbody></table></div>
    {form && <OrderForm data={data} o={form === 'new' ? null : form} onClose={() => setForm(null)} onDone={(id) => { setForm(null); done(); setView(id) }} />}
    {cur && <ViewOrder o={cur} data={data} recs={od.recs.filter((x) => x.order_id === cur.id)} supplier={sname(cur.supplier_id)} onClose={() => setView(null)} onEdit={() => { setForm(cur); setView(null) }} onDone={done} />}
  </div>
}

function OrderForm({ data, o, onClose, onDone }: { data: any; o: any; onClose: () => void; onDone: (id: string) => void }) {
  const toast = useToast(); const prods = data.products.filter((p: any) => p.active)
  const [sup, setSup] = useState(o?.supplier_id || data.suppliers[0].id); const [wh, setWh] = useState<string>(o?.warehouse_id || data.whs[0]?.id || '')
  const [exp, setExp] = useState(o?.expected_date || ''); const [note, setNote] = useState(o?.note || '')
  const [pid, setPid] = useState(prods[0]?.id || ''); const [qty, setQty] = useState(''); const [cost, setCost] = useState(() => ((prods[0]?.cost || 0) / 100).toFixed(isCL() ? 0 : 2))
  const [lines, setLines] = useState<{ product_id: string; name: string; qty: number; cost: number }[]>(() => (o?.purchase_order_items || []).map((x: any) => ({ product_id: x.product_id, name: x.name, qty: num(x.qty), cost: num(x.cost) })))
  const [busy, setBusy] = useState(false); const total = lines.reduce((a, l) => a + Math.round(l.qty * l.cost), 0)
  const addLine = () => { const q = parseFloat(qty), c = Math.round((parseFloat(cost) || 0) * 100); if (!(q > 0)) return toast('Escribe la cantidad'); if (c < 0) return toast('El costo no puede ser negativo')
    const p = prods.find((x: any) => x.id === pid); setLines([...lines, { product_id: pid, name: p.name, qty: q, cost: c }]); setQty('') }
  const save = async () => { if (!lines.length) return toast('Agrega productos a la orden'); setBusy(true)
    try { const r = await rpc<any>('save_purchase_order', { p: { id: o?.id || null, supplier_id: sup, warehouse_id: wh || null, expected_date: exp || null, note: note.trim() || null, items: lines.map(({ product_id, qty, cost }) => ({ product_id, qty, cost })) } })
      toast(`Orden ${r.number} ${o ? 'modificada' : 'creada'}`); onDone(r.id) } catch (e: any) { toast(e.message); setBusy(false) } }
  return <Modal title={o ? 'Modificar orden ' + o.number : 'Nueva orden de compra'} onClose={onClose} wide>
    <div className="fgrid"><Field label="Proveedor" id="oc-s"><select id="oc-s" value={sup} onChange={(e) => setSup(e.target.value)}>{data.suppliers.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <Field label="Fecha esperada de entrega" id="oc-e"><input id="oc-e" type="date" value={exp} onChange={(e) => setExp(e.target.value)} /></Field>
      {data.whs.length > 1 && <Field label="Recibir en la bodega" id="oc-w"><select id="oc-w" value={wh} onChange={(e) => setWh(e.target.value)}>{data.whs.map((w: any) => <option key={w.id} value={w.id}>{w.name}{w.branches && !w.branches.is_main ? ' · ' + w.branches.name : ''}</option>)}</select></Field>}
      <Field label="Nota para el proveedor (opcional)" id="oc-n" full><input id="oc-n" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
    <div className="panel" style={{ background: 'var(--zone)', border: 0 }}><div className="fgrid">
      <Field label="Producto" id="ol-p" full><select id="ol-p" value={pid} onChange={(e) => { setPid(e.target.value); const p = prods.find((x: any) => x.id === e.target.value); setCost(((p?.cost || 0) / 100).toFixed(isCL() ? 0 : 2)) }}>{prods.map((p: any) => <option key={p.id} value={p.id}>{p.code} · {p.name} (hay {Number(p.stock)})</option>)}</select></Field>
      <Field label="Cantidad" id="ol-q"><input id="ol-q" type="number" min={1} step="1" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      <Field label={isCL() ? 'Costo pactado neto ($)' : 'Costo pactado ($)'} id="ol-c"><input id="ol-c" type="number" min={0} step={isCL() ? 1 : 0.01} inputMode={isCL() ? 'numeric' : 'decimal'} value={cost} onChange={(e) => setCost(e.target.value)} /></Field></div>
      <button className="btn ghost" style={{ marginTop: 10 }} onClick={addLine}>Agregar a la orden</button></div>
    <table><tbody>{lines.map((l, i) => <tr key={i}><td>{l.name}</td><td className="r">{l.qty} × {usd(l.cost)}</td><td className="r"><b>{usd(Math.round(l.qty * l.cost))}</b></td><td className="r"><button className="link" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Quitar</button></td></tr>)}
      {!lines.length && <tr><td className="empty">Agrega los productos que vas a pedir.</td></tr>}</tbody></table>
    <div className="mh"><b>Total: {usd(total)}</b></div>
    <button className="btn big" onClick={save} disabled={busy || !lines.length}>{o ? 'Guardar cambios' : 'Crear orden'}</button></Modal>
}

function ViewOrder({ o, data, recs, supplier, onClose, onEdit, onDone }: { o: any; data: any; recs: any[]; supplier: string; onClose: () => void; onEdit: () => void; onDone: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast()
  const [rcv, setRcv] = useState(false); const [cls, setCls] = useState(false)
  const it = o.purchase_order_items as any[], any = it.some((x) => num(x.received) > 0), active = ['abierta', 'parcial'].includes(o.status)
  const s = data.suppliers.find((x: any) => x.id === o.supplier_id), w = data.whs.find((x: any) => x.id === o.warehouse_id)
  return <Modal title={'Orden ' + o.number} onClose={onClose} wide>
    <div className="inv-doc">
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>{co.logo_path && <img className="doc-logo" src={logoUrl(co.logo_path)} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />}<div><h2 style={{ margin: 0 }}>{co.name}</h2><div>{cfg().idShort} {idFmt(co.rif)}</div>{co.address && <div>{co.address}</div>}</div></div>
        <div style={{ textAlign: 'right' }}><b>ORDEN DE COMPRA {o.number}</b><br />Fecha: {fdate(o.created_at)}{o.expected_date && <><br />Entrega esperada: {fdate(o.expected_date + 'T12:00')}</>}</div></div>
      <p style={{ margin: '10px 0' }}><b>Proveedor:</b> {supplier}{s?.rif ? ' · ' + cfg().idShort + ' ' + idFmt(s.rif) : ''}{s?.phone ? ' · ' + s.phone : ''}{w ? <><br /><b>Entregar en:</b> {w.name}{w.branches && !w.branches.is_main ? ' · ' + w.branches.name : ''}</> : null}</p>
      <table><thead><tr><th>Producto</th><th className="r">Pedido</th><th className="r">Recibido</th><th className="r">Pendiente</th><th className="r">{isCL() ? 'Costo neto' : 'Costo'}</th><th className="r">Total</th></tr></thead><tbody>
        {it.map((x) => <tr key={x.id}><td>{x.name}</td><td className="r">{qtxt(x.qty)}</td><td className="r">{qtxt(x.received)}</td><td className="r">{active ? <b>{qtxt(num(x.qty) - num(x.received))}</b> : qtxt(num(x.qty) - num(x.received))}</td><td className="r">{usd(num(x.cost))}</td><td className="r">{usd(Math.round(num(x.qty) * num(x.cost)))}</td></tr>)}
        <tr><td colSpan={5} className="r"><b>Total</b></td><td className="r"><b>{usd(num(o.total))}</b></td></tr></tbody></table>
      {o.note && <p style={{ margin: '8px 0 0' }}><b>Nota:</b> {o.note}</p>}
    </div>
    <p style={{ margin: 0 }}>Estado: <span className={'badge ' + (orderLate(o) ? 'red' : ST[o.status][0])}>{orderLate(o) ? 'Atrasada' : ST[o.status][1]}</span>{o.profiles?.name && <span className="sub"> · creada por {o.profiles.name}</span>}{o.close_reason && <><br /><span className="sub">Motivo: {o.close_reason}</span></>}</p>
    {recs.length > 0 && <><h3 style={{ margin: '4px 0 0' }}>Recepciones</h3><table><tbody>{recs.map((r) => <tr key={r.id}><td><b>{r.number}</b>{r.supplier_doc && <span className="sub"> · fact. {r.supplier_doc}</span>}</td><td className="sub">{fdate(r.created_at)}</td><td className="r">{usd(num(r.total))}</td><td>{r.status === 'pagada' ? <span className="badge ok">Pagada</span> : <span className="badge tag">Por pagar</span>}</td></tr>)}</tbody></table></>}
    <div className="tools">{active && <button className="btn" onClick={() => setRcv(true)}>Recibir mercancía</button>}
      {o.status === 'abierta' && !any && <button className="btn ghost" onClick={onEdit}>Modificar</button>}
      {active && <button className="btn ghost" onClick={() => setCls(true)}>{any ? 'Cerrar con faltante' : 'Anular orden'}</button>}
      <button className="btn ghost" onClick={() => { try { window.print() } catch { toast('La impresión no está disponible') } }}>Imprimir / Guardar PDF</button></div>
    {rcv && <Receive o={o} data={data} onClose={() => setRcv(false)} onDone={(r) => { setRcv(false); toast(`Compra ${r.number} registrada${r.order_status === 'recibida' ? ': la orden quedó completa' : ''}`); onDone() }} />}
    {cls && <CloseOrder o={o} any={any} onClose={() => setCls(false)} onDone={(st) => { setCls(false); toast(st === 'anulada' ? `Orden ${o.number} anulada` : `Orden ${o.number} cerrada con faltante`); onDone() }} />}
  </Modal>
}

function Receive({ o, data, onClose, onDone }: { o: any; data: any; onClose: () => void; onDone: (r: any) => void }) {
  const toast = useToast(); const pend = (o.purchase_order_items as any[]).filter((x) => num(x.qty) > num(x.received))
  const [q, setQ] = useState<Record<string, string>>(() => Object.fromEntries(pend.map((x) => [x.id, String(num(x.qty) - num(x.received))])))
  const [c, setC] = useState<Record<string, string>>(() => Object.fromEntries(pend.map((x) => [x.id, (num(x.cost) / 100).toFixed(isCL() ? 0 : 2)])))
  const [doc, setDoc] = useState(''); const [paid, setPaid] = useState(false); const [due, setDue] = useState(''); const [wh, setWh] = useState<string>(o.warehouse_id || data.whs[0]?.id || ''); const [busy, setBusy] = useState(false)
  const s = data.suppliers.find((x: any) => x.id === o.supplier_id)
  const total = pend.reduce((a, x) => a + Math.round((parseFloat(q[x.id]) || 0) * Math.round((parseFloat(c[x.id]) || 0) * 100)), 0)
  const save = async () => { setBusy(true)
    try { const r = await rpc<any>('receive_purchase_order', { p_order: o.id, p: { supplier_doc: doc.trim() || null, paid, due_date: !paid && due ? due : null, warehouse_id: wh || null,
        items: pend.map((x) => ({ item_id: x.id, qty: parseFloat(q[x.id]) || 0, cost: Math.round((parseFloat(c[x.id]) || 0) * 100) })) } }); onDone(r) }
    catch (e: any) { toast(e.message); setBusy(false) } }
  return <Modal title={'Recibir mercancía · ' + o.number} onClose={onClose} wide>
    <p className="note" style={{ margin: 0 }}>Indica cuánto llegó de cada producto (0 si no llegó). Lo recibido suma al inventario y crea una compra por pagar.</p>
    <table><thead><tr><th>Producto</th><th className="r">Pendiente</th><th className="r">Llegó</th><th className="r">{isCL() ? 'Costo neto ($)' : 'Costo ($)'}</th></tr></thead><tbody>
      {pend.map((x, i) => <tr key={x.id}><td>{x.name}</td><td className="r">{qtxt(num(x.qty) - num(x.received))}</td>
        <td className="r"><input id={'rc-q' + i} type="number" min={0} max={num(x.qty) - num(x.received)} step="1" inputMode="decimal" style={{ width: 90 }} value={q[x.id]} onChange={(e) => setQ({ ...q, [x.id]: e.target.value })} /></td>
        <td className="r"><input id={'rc-c' + i} type="number" min={0} step={isCL() ? 1 : 0.01} inputMode="decimal" style={{ width: 110 }} value={c[x.id]} onChange={(e) => setC({ ...c, [x.id]: e.target.value })} /></td></tr>)}</tbody></table>
    <div className="fgrid"><Field label="Nº factura del proveedor" id="rc-d"><input id="rc-d" value={doc} onChange={(e) => setDoc(e.target.value)} /></Field>
      {data.whs.length > 1 && <Field label="Recibir en la bodega" id="rc-w"><select id="rc-w" value={wh} onChange={(e) => setWh(e.target.value)}>{data.whs.map((w: any) => <option key={w.id} value={w.id}>{w.name}{w.branches && !w.branches.is_main ? ' · ' + w.branches.name : ''}</option>)}</select></Field>}
      {!paid && <Field label={'Vence (vacío = ' + (s?.credit_days ? s.credit_days + ' días del proveedor' : 'sin vencimiento') + ')'} id="rc-v"><input id="rc-v" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}</div>
    <div className="mh"><b>Total recibido: {usd(total)}</b><label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} /> Ya está pagada</label></div>
    <button className="btn big" onClick={save} disabled={busy || !pend.some((x) => parseFloat(q[x.id]) > 0)}>Registrar recepción</button></Modal>
}

function CloseOrder({ o, any, onClose, onDone }: { o: any; any: boolean; onClose: () => void; onDone: (status: string) => void }) {
  const toast = useToast(); const [why, setWhy] = useState(''); const [busy, setBusy] = useState(false)
  const save = async () => { if (why.trim().length < 5) return toast('Escribe el motivo (mínimo 5 caracteres)'); setBusy(true)
    try { onDone(await rpc<string>('close_purchase_order', { p_order: o.id, p_reason: why.trim() })) } catch (e: any) { toast(e.message); setBusy(false) } }
  return <Modal title={(any ? 'Cerrar con faltante · ' : 'Anular · ') + o.number} onClose={onClose}>
    <p className="note" style={{ margin: 0 }}>{any ? 'Lo que falta por recibir ya no se espera. Las compras ya registradas no cambian.' : 'No se ha recibido nada de esta orden: quedará anulada.'}</p>
    <Field label="Motivo" id="oc-m"><textarea id="oc-m" rows={3} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={any ? 'Ej.: el proveedor no tiene más existencia' : 'Ej.: pedido por error'} /></Field>
    <button className="btn big" onClick={save} disabled={busy}>{any ? 'Cerrar con faltante' : 'Anular orden'}</button></Modal>
}
