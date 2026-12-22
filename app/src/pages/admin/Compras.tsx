import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { usd, fdate } from '../../lib/format'
import { useLoad, Loading, Modal, Field, useToast } from '../../ui/kit'
import { cfg, docWarning, idFmt, isCL } from '../../lib/country'

async function load() {
  const [pu, su, pr, co, wh] = await Promise.all([
    sb.from('purchases').select('id,number,supplier_id,supplier_doc,total,status,created_at').order('created_at', { ascending: false }).limit(300),
    sb.from('suppliers').select('id,name,rif,phone').order('name'),
    sb.from('products').select('id,code,name,stock,active').order('name'),
    rpc<{ id: string; cost: number }[]>('product_costs'),
    sb.from('warehouses').select('id,name,is_main,active,branches(name,is_main)').eq('active', true),
  ])
  for (const r of [pu, su, pr]) if (r.error) throw new Error(r.error.message)
  const cost = new Map(co.map((c) => [c.id, Number(c.cost)]))
  const whs = ((wh.data || []) as any[]).sort((a, b) => Number(!!b.branches?.is_main) - Number(!!a.branches?.is_main) || Number(b.is_main) - Number(a.is_main) || a.name.localeCompare(b.name))
  return { whs, purchases: pu.data as any[], suppliers: su.data as any[], products: (pr.data as any[]).map((p) => ({ ...p, cost: cost.get(p.id) || 0 })) }
}

export default function Compras() {
  const toast = useToast(); const { data, error, reload } = useLoad(load, [])
  const [nw, setNw] = useState(false); const [view, setView] = useState<any>(null); const [sup, setSup] = useState<any | 'new' | null>(null)
  if (!data) return <Loading error={error} />
  const sname = (id: string) => data.suppliers.find((s) => s.id === id)?.name || '—'
  const m = new Date(); const month = data.purchases.filter((p) => new Date(p.created_at).getMonth() === m.getMonth() && new Date(p.created_at).getFullYear() === m.getFullYear())
  const pend = data.purchases.filter((p) => p.status === 'pendiente')
  return <>
    <div className="kpis"><div className="kpi hi"><small>Comprado este mes</small><span className="num">{usd(month.reduce((a, p) => a + Number(p.total), 0))}</span><em>a costo · {month.length} compras</em></div>
      <div className="kpi"><small>Por pagar a proveedores</small><span className="num">{usd(pend.reduce((a, p) => a + Number(p.total), 0))}</span><em>{pend.length} facturas pendientes</em></div></div>
    <div className="cols">
      <div className="panel"><div className="mh"><h3 style={{ margin: 0 }}>Compras</h3><button className="btn sm" onClick={() => data.suppliers.length ? setNw(true) : toast('Primero registra un proveedor')}>+ Registrar compra</button></div>
        <p className="note">Cada compra suma existencia y actualiza el costo del producto.</p>
        <div className="scroll"><table><thead><tr><th>Número</th><th>Fecha</th><th>Proveedor</th><th className="r">Total</th><th>Estado</th></tr></thead><tbody>
          {data.purchases.map((p) => <tr key={p.id} className="click" onClick={() => setView(p)}><td><b>{p.number}</b>{p.supplier_doc && <><br /><span className="sub">fact. {p.supplier_doc}</span></>}</td><td className="sub">{fdate(p.created_at)}</td><td>{sname(p.supplier_id)}</td><td className="r"><b>{usd(Number(p.total))}</b></td>
            <td>{p.status === 'pagada' ? <span className="badge ok">Pagada</span> : <span className="badge tag">Pendiente</span>}</td></tr>)}
          {!data.purchases.length && <tr><td colSpan={5} className="empty">Aún no hay compras.</td></tr>}</tbody></table></div></div>
      <div className="panel"><div className="mh"><h3 style={{ margin: 0 }}>Proveedores</h3><button className="btn sm ghost" onClick={() => setSup('new')}>+ Proveedor</button></div>
        <table><tbody>{data.suppliers.map((s) => { const ps = data.purchases.filter((p) => p.supplier_id === s.id), due = ps.filter((p) => p.status === 'pendiente').reduce((a, p) => a + Number(p.total), 0)
          return <tr key={s.id} className="click" onClick={() => setSup(s)}><td><b>{s.name}</b><br /><span className="sub">{s.rif || '—'} · {s.phone || 'sin teléfono'}</span></td><td className="r">{usd(ps.reduce((a, p) => a + Number(p.total), 0))}{due > 0 && <><br /><span className="badge tag">debe {usd(due)}</span></>}</td></tr> })}
          {!data.suppliers.length && <tr><td className="empty">Aún no hay proveedores.</td></tr>}</tbody></table></div>
    </div>
    {nw && <NewPurchase data={data} onClose={() => setNw(false)} onDone={() => { setNw(false); reload() }} />}
    {view && <ViewPurchase p={view} supplier={sname(view.supplier_id)} onClose={() => setView(null)} onDone={() => { setView(null); reload() }} />}
    {sup && <SupplierModal s={sup === 'new' ? null : sup} onClose={() => setSup(null)} onDone={() => { setSup(null); reload() }} />}
  </>
}

function NewPurchase({ data, onClose, onDone }: { data: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const prods = data.products.filter((p: any) => p.active)
  const [sup, setSup] = useState(data.suppliers[0].id); const [doc, setDoc] = useState(''); const [paid, setPaid] = useState(false); const [wh, setWh] = useState<string>(data.whs[0]?.id || '')
  const [pid, setPid] = useState(prods[0]?.id || ''); const [qty, setQty] = useState(''); const [cost, setCost] = useState(() => ((prods[0]?.cost || 0) / 100).toFixed(isCL() ? 0 : 2))
  const [lines, setLines] = useState<{ product_id: string; name: string; qty: number; cost: number }[]>([]); const [busy, setBusy] = useState(false)
  const total = lines.reduce((a, l) => a + Math.round(l.qty * l.cost), 0)
  const addLine = () => { const q = parseFloat(qty), c = Math.round((parseFloat(cost) || 0) * 100); if (!(q > 0)) return toast('Escribe la cantidad'); if (c < 0) return toast('El costo no puede ser negativo')
    const p = prods.find((x: any) => x.id === pid); setLines([...lines, { product_id: pid, name: p.name, qty: q, cost: c }]); setQty('') }
  const save = async () => { if (!lines.length) return toast('Agrega los productos que llegaron'); setBusy(true)
    try { const r = await rpc('register_purchase', { p: { supplier_id: sup, supplier_doc: doc.trim() || null, paid, warehouse_id: wh || null, items: lines.map(({ product_id, qty, cost }) => ({ product_id, qty, cost })) } }); toast(`Compra ${r.number} guardada: existencia actualizada`); onDone() }
    catch (e: any) { toast(e.message); setBusy(false) } }
  return <Modal title="Registrar compra" onClose={onClose} wide>
    <div className="fgrid"><Field label="Proveedor" id="pu-s"><select id="pu-s" value={sup} onChange={(e) => setSup(e.target.value)}>{data.suppliers.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <Field label="Nº factura del proveedor" id="pu-d"><input id="pu-d" value={doc} onChange={(e) => setDoc(e.target.value)} /></Field>
      {data.whs.length > 1 && <Field label="Recibir en la bodega" id="pu-w"><select id="pu-w" value={wh} onChange={(e) => setWh(e.target.value)}>{data.whs.map((w: any) => <option key={w.id} value={w.id}>{w.name}{w.branches && !w.branches.is_main ? ' · ' + w.branches.name : ''}</option>)}</select></Field>}</div>
    <div className="panel" style={{ background: 'var(--zone)', border: 0 }}><div className="fgrid">
      <Field label="Producto" id="pl-p" full><select id="pl-p" value={pid} onChange={(e) => { setPid(e.target.value); const p = prods.find((x: any) => x.id === e.target.value); setCost(((p?.cost || 0) / 100).toFixed(isCL() ? 0 : 2)) }}>{prods.map((p: any) => <option key={p.id} value={p.id}>{p.code} · {p.name} (hay {Number(p.stock)})</option>)}</select></Field>
      <Field label="Cantidad" id="pl-q"><input id="pl-q" type="number" min={1} step="1" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      <Field label={isCL() ? 'Costo unitario neto ($)' : 'Costo unitario ($)'} id="pl-c"><input id="pl-c" type="number" min={0} step={isCL() ? 1 : 0.01} inputMode={isCL() ? 'numeric' : 'decimal'} value={cost} onChange={(e) => setCost(e.target.value)} /></Field></div>
      <button className="btn ghost" style={{ marginTop: 10 }} onClick={addLine}>Agregar a la compra</button></div>
    <table><tbody>{lines.map((l, i) => <tr key={i}><td>{l.name}</td><td className="r">{l.qty} × {usd(l.cost)}</td><td className="r"><b>{usd(Math.round(l.qty * l.cost))}</b></td><td className="r"><button className="link" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Quitar</button></td></tr>)}
      {!lines.length && <tr><td className="empty">Agrega los productos que llegaron.</td></tr>}</tbody></table>
    <div className="mh"><b>Total: {usd(total)}</b><label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} /> Ya está pagada</label></div>
    <button className="btn big" onClick={save} disabled={busy || !lines.length}>Guardar compra</button></Modal>
}

function ViewPurchase({ p, supplier, onClose, onDone }: { p: any; supplier: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const { data, error } = useLoad(async () => { const r = await sb.from('purchase_items').select('id,name,qty,cost').eq('purchase_id', p.id); if (r.error) throw new Error(r.error.message); return r.data as any[] }, [p.id])
  return <Modal title={'Compra ' + p.number} onClose={onClose} wide><p style={{ margin: 0 }}>{supplier}{p.supplier_doc && ' · factura ' + p.supplier_doc} · {fdate(p.created_at)}</p>
    {!data ? <Loading error={error} /> : <table><thead><tr><th>Producto</th><th className="r">Cant.</th><th className="r">Costo</th><th className="r">Total</th></tr></thead><tbody>
      {data.map((i) => <tr key={i.id}><td>{i.name}</td><td className="r">{Number(i.qty)}</td><td className="r">{usd(Number(i.cost))}</td><td className="r">{usd(Math.round(Number(i.qty) * Number(i.cost)))}</td></tr>)}
      <tr><td colSpan={3}><b>Total</b></td><td className="r"><b>{usd(Number(p.total))}</b></td></tr></tbody></table>}
    {p.status === 'pendiente' ? <button className="btn big" onClick={async () => { try { await rpc('mark_purchase_paid', { p_id: p.id }); toast('Compra marcada como pagada'); onDone() } catch (e: any) { toast(e.message) } }}>Marcar como pagada</button> : <span className="badge ok">Pagada</span>}</Modal>
}

function SupplierModal({ s, onClose, onDone }: { s: any; onClose: () => void; onDone: () => void }) {
  const { me } = useSession(); const toast = useToast(); const [f, setF] = useState({ name: s?.name || '', rif: s?.rif || '', phone: s?.phone || '' }); const [busy, setBusy] = useState(false)
  const save = async () => { if (!f.name.trim()) return toast('Escribe el nombre'); if (docWarning(f.rif)) return toast(docWarning(f.rif)); setBusy(true)
    const row = { name: f.name.trim(), rif: idFmt(f.rif.trim()) || null, phone: f.phone.trim() || null }
    const r = s ? await sb.from('suppliers').update(row).eq('id', s.id) : await sb.from('suppliers').insert({ ...row, company_id: me!.company!.id })
    setBusy(false); if (r.error) return toast(r.error.message); toast(s ? 'Proveedor actualizado' : 'Proveedor guardado'); onDone() }
  return <Modal title={s ? 'Editar proveedor' : 'Nuevo proveedor'} onClose={onClose}><div className="fgrid">
    <Field label="Nombre o razón social" id="ns-n"><input id="ns-n" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <Field label={cfg().idShort} id="ns-r"><input id="ns-r" maxLength={20} placeholder={cfg().idPlaceholder} value={f.rif} onChange={(e) => setF({ ...f, rif: e.target.value })} />{docWarning(f.rif) && <span className="note" style={{ color: 'var(--red)' }}>{docWarning(f.rif)}</span>}</Field>
    <Field label="Teléfono" id="ns-p"><input id="ns-p" type="tel" maxLength={20} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field></div>
    <button className="btn big" onClick={save} disabled={busy}>Guardar proveedor</button></Modal>
}
