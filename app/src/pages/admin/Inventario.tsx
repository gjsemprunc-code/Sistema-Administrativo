import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { usd, fdate } from '../../lib/format'
import { useLoad, Loading, Modal, Field, useToast } from '../../ui/kit'

type P = { id: string; code: string; barcode: string | null; name: string; category: string; prices: Record<string, number>; taxable: boolean; stock: number; min_stock: number; active: boolean; cost?: number }

async function load(admin: boolean) {
  const p = await sb.from('products').select('id,code,barcode,name,category,prices,taxable,stock,min_stock,active').order('name')
  if (p.error) throw new Error(p.error.message)
  const list = p.data as P[]
  if (admin) { const c = await rpc<{ id: string; cost: number }[]>('product_costs'); const m = new Map(c.map((x) => [x.id, Number(x.cost)])); list.forEach((x) => x.cost = m.get(x.id) ?? 0) }
  return list
}
const cents = (v: string) => Math.round((parseFloat(String(v).replace(',', '.')) || 0) * 100)

export default function Inventario() {
  const { me } = useSession(); const co = me!.company!; const admin = me!.role === 'admin'; const toast = useToast()
  const { data, error, reload } = useLoad(() => load(admin), [])
  const [q, setQ] = useState(''); const [f, setF] = useState('todos'); const [edit, setEdit] = useState<P | 'new' | null>(null); const [adj, setAdj] = useState<P | null>(null)
  const [moves, setMoves] = useState(false); const [imp, setImp] = useState(false)
  if (!data) return <Loading error={error} />
  const act = data.filter((p) => p.active), low = act.filter((p) => Number(p.stock) <= Number(p.min_stock))
  const ql = q.toLowerCase().trim()
  const list = data.filter((p) => (f === 'inactivos' ? !p.active : p.active) && (f !== 'bajo' || Number(p.stock) <= Number(p.min_stock)) && (!ql || `${p.name} ${p.code} ${p.barcode || ''} ${p.category}`.toLowerCase().includes(ql)))
  const toggle = async (p: P) => { const { error } = await sb.from('products').update({ active: !p.active }).eq('id', p.id); if (error) return toast(error.message); toast(p.active ? 'Producto desactivado: ya no aparece en la venta' : 'Producto activado'); reload() }
  return <>
    {admin && <div className="kpis">
      <div className="kpi hi"><small>Inventario valorizado (a costo)</small><span className="num">{usd(act.reduce((a, p) => a + Number(p.stock) * (p.cost || 0), 0))}</span><em>{act.length} productos activos</em></div>
      <div className="kpi"><small>A precio de venta (detal)</small><span className="num">{usd(act.reduce((a, p) => a + Number(p.stock) * (p.prices.detal || 0), 0))}</span><em>sin IVA</em></div>
      <div className="kpi"><small>Por agotarse</small><span className="num">{low.length}</span><em>{low.slice(0, 3).map((p) => p.name).join(', ') || 'todo en orden'}</em></div></div>}
    <div className="tools"><input className="search" placeholder="Buscar por nombre, código o categoría…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar en inventario" />
      <div className="chips"><button className={'chip' + (f === 'todos' ? ' on' : '')} onClick={() => setF('todos')}>Todos</button><button className={'chip' + (f === 'bajo' ? ' on' : '')} onClick={() => setF('bajo')}>Por agotarse ({low.length})</button>
        {admin && <button className={'chip' + (f === 'inactivos' ? ' on' : '')} onClick={() => setF('inactivos')}>Inactivos ({data.length - act.length})</button>}</div>
      {admin && <><button className="btn" onClick={() => setEdit('new')}>+ Producto</button><button className="btn ghost" onClick={() => setImp(true)}>Importar lista</button><button className="btn ghost" onClick={() => setMoves(true)}>Movimientos</button></>}</div>
    <div className="scroll"><table><thead><tr><th>Código</th><th>Producto</th><th className="hide-s">Categoría</th><th className="r">Existencia</th>{admin && <th className="r">Costo</th>}<th className="r">Precio detal</th><th className="r hide-s">IVA</th>{admin && <th />}</tr></thead><tbody>
      {list.map((p) => <tr key={p.id}><td className="sub">{p.code}{p.barcode && <><br />{p.barcode}</>}</td><td><b>{p.name}</b></td><td className="hide-s sub">{p.category}</td>
        <td className="r">{Number(p.stock) <= Number(p.min_stock) ? <span className="badge red">{Number(p.stock)}</span> : Number(p.stock)}</td>{admin && <td className="r">{usd(p.cost || 0)}</td>}
        <td className="r">{usd(p.prices.detal || 0)}</td><td className="r hide-s sub">{p.taxable ? co.iva + '%' : 'Exento'}</td>
        {admin && <td className="r"><button className="btn sm ghost" onClick={() => setAdj(p)}>Ajustar</button> <button className="btn sm ghost" onClick={() => setEdit(p)}>Editar</button> <button className="btn sm ghost" onClick={() => toggle(p)}>{p.active ? 'Desactivar' : 'Activar'}</button></td>}</tr>)}
      {!list.length && <tr><td colSpan={8} className="empty">{data.length ? 'No hay productos que coincidan.' : 'Aún no hay productos.' + (admin ? ' Agrega el primero o importa tu lista desde Excel.' : '')}</td></tr>}</tbody></table></div>
    {edit && <ProductModal p={edit === 'new' ? null : edit} all={data} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload() }} />}
    {adj && <AdjustModal p={adj} onClose={() => setAdj(null)} onDone={() => { setAdj(null); reload() }} />}
    {moves && <MovesModal onClose={() => setMoves(false)} />}
    {imp && <ImportModal all={data} onClose={() => setImp(false)} onDone={() => { setImp(false); reload() }} />}
  </>
}

function ProductModal({ p, all, onClose, onDone }: { p: P | null; all: P[]; onClose: () => void; onDone: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast(); const cats = [...new Set(all.map((x) => x.category))]
  const [f, setF] = useState({ code: p?.code || String(1000 + all.length), barcode: p?.barcode || '', name: p?.name || '', category: p?.category || cats[0] || 'General', taxable: p ? p.taxable : true,
    cost: p ? ((p.cost || 0) / 100).toFixed(2) : '', min: String(p?.min_stock ?? 5), stock: '0', prices: Object.fromEntries(co.price_lists.map((l) => [l.key, p?.prices[l.key] != null ? (p.prices[l.key] / 100).toFixed(2) : ''])) as Record<string, string> })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const det = cents(f.prices.detal); if (!f.name.trim() || det <= 0) return toast('Nombre y precio detal son obligatorios')
    if (!f.code.trim()) return toast('Escribe el código'); if (cents(f.cost) < 0 || parseFloat(f.min) < 0) return toast('El costo y el mínimo no pueden ser negativos')
    const bar = f.barcode.replace(/\s/g, '') || null
    if (all.some((x) => x.id !== p?.id && x.code === f.code.trim())) return toast('Ya existe un producto con el código ' + f.code)
    if (bar && all.some((x) => x.id !== p?.id && (x.barcode === bar || x.code === bar))) return toast('Ese código de barras ya está en otro producto')
    const prices: Record<string, number> = {}; co.price_lists.forEach((l) => { const v = cents(f.prices[l.key]); if (v > 0) prices[l.key] = v })
    const row = { code: f.code.trim(), barcode: bar, name: f.name.trim(), category: f.category.trim() || 'General', taxable: f.taxable, cost: cents(f.cost), prices, min_stock: parseFloat(f.min) || 0 }
    setBusy(true)
    const r = p ? await sb.from('products').update(row).eq('id', p.id) : await sb.from('products').insert({ ...row, company_id: co.id, stock: 0 }).select('id').single()
    if (r.error) { setBusy(false); return toast(/duplicate|unique/i.test(r.error.message) ? 'Código o código de barras repetido' : r.error.message) }
    const ini = parseFloat(f.stock) || 0
    if (!p && ini > 0) await rpc('adjust_stock', { p_product: (r.data as any).id, p_mode: 'in', p_qty: ini, p_reason: 'Existencia inicial' }).catch((e) => toast(e.message))
    if (row.cost > det) toast('Aviso: el costo es mayor que el precio detal'); else toast('Producto guardado')
    onDone()
  }
  return <Modal title={p ? 'Editar producto' : 'Nuevo producto'} onClose={onClose} wide><div className="fgrid">
    <Field label="Código" id="ep-c"><input id="ep-c" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
    <Field label="Código de barras (opcional)" id="ep-b"><input id="ep-b" inputMode="numeric" maxLength={20} placeholder="Escanéalo aquí" value={f.barcode} onChange={(e) => setF({ ...f, barcode: e.target.value })} /></Field>
    <Field label="Nombre" id="ep-n"><input id="ep-n" maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <Field label="Categoría" id="ep-k"><input id="ep-k" list="catlist" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /><datalist id="catlist">{cats.map((c) => <option key={c} value={c} />)}</datalist></Field>
    <Field label="IVA" id="ep-t"><select id="ep-t" value={f.taxable ? '1' : '0'} onChange={(e) => setF({ ...f, taxable: e.target.value === '1' })}><option value="1">Gravado ({co.iva}%)</option><option value="0">Exento</option></select></Field>
    <Field label="Costo ($)" id="ep-co"><input id="ep-co" type="number" min={0} step="0.01" inputMode="decimal" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></Field>
    {co.price_lists.map((l) => <Field key={l.key} label={`Precio ${l.name} ($)`} id={'ep-l-' + l.key}><input id={'ep-l-' + l.key} type="number" min={0} step="0.01" inputMode="decimal" value={f.prices[l.key]} onChange={(e) => setF({ ...f, prices: { ...f.prices, [l.key]: e.target.value } })} /></Field>)}
    {!p && <Field label="Existencia inicial" id="ep-s"><input id="ep-s" type="number" min={0} step="1" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} /></Field>}
    <Field label="Avisarme cuando queden" id="ep-m"><input id="ep-m" type="number" min={0} step="1" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field></div>
    {cents(f.prices.detal) > 0 && <p className="note">Margen detal: {Math.round((cents(f.prices.detal) - cents(f.cost)) / cents(f.prices.detal) * 100)}%</p>}
    <button className="btn big" onClick={save} disabled={busy}>Guardar producto</button></Modal>
}

function AdjustModal({ p, onClose, onDone }: { p: P; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [mode, setMode] = useState('in'); const [qty, setQty] = useState(''); const [reason, setReason] = useState('Conteo de inventario'); const [busy, setBusy] = useState(false)
  const save = async () => { const q = parseFloat(qty); if (!(q >= 0) || qty === '') return toast('Escribe la cantidad'); setBusy(true)
    try { const n = await rpc('adjust_stock', { p_product: p.id, p_mode: mode, p_qty: q, p_reason: reason }); toast(`Existencia de ${p.name}: ${Number(n)}`); onDone() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <Modal title="Ajustar existencia" onClose={onClose}><p style={{ margin: 0 }}><b>{p.name}</b> · hay {Number(p.stock)} und</p><div className="fgrid">
    <Field label="Tipo" id="aj-t"><select id="aj-t" value={mode} onChange={(e) => setMode(e.target.value)}><option value="in">Entrada (+)</option><option value="out">Salida (−)</option><option value="set">Conteo físico (fijar)</option></select></Field>
    <Field label="Cantidad" id="aj-q"><input id="aj-q" type="number" min={0} step="1" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
    <Field label="Motivo" id="aj-n" full><select id="aj-n" value={reason} onChange={(e) => setReason(e.target.value)}>{['Conteo de inventario', 'Merma o daño', 'Producto vencido', 'Uso interno', 'Devolución a proveedor', 'Otro'].map((r) => <option key={r}>{r}</option>)}</select></Field></div>
    <button className="btn big" onClick={save} disabled={busy}>Guardar ajuste</button></Modal>
}

function MovesModal({ onClose }: { onClose: () => void }) {
  const { data, error } = useLoad(async () => { const r = await sb.from('stock_moves').select('id,qty,reason,created_at,products(name)').order('created_at', { ascending: false }).limit(150); if (r.error) throw new Error(r.error.message); return r.data as any[] }, [])
  return <Modal title="Movimientos de inventario" onClose={onClose} wide>{!data ? <Loading error={error} /> : <><p className="note">Últimos 150 movimientos: ventas, compras, devoluciones y ajustes.</p>
    <div className="scroll"><table><thead><tr><th>Fecha</th><th>Producto</th><th>Origen</th><th className="r">Cant.</th></tr></thead><tbody>
      {data.map((m) => <tr key={m.id}><td className="sub">{fdate(m.created_at)}</td><td>{m.products?.name}</td><td className="sub">{m.reason}</td><td className="r" style={{ color: Number(m.qty) < 0 ? 'var(--red)' : 'var(--ok)' }}>{Number(m.qty) > 0 ? '+' : ''}{Number(m.qty)}</td></tr>)}
      {!data.length && <tr><td colSpan={4} className="empty">Sin movimientos todavía.</td></tr>}</tbody></table></div></>}</Modal>
}

/** Importación desde Excel: código; nombre; categoría; costo; precio detal; existencia. Acepta 1.234,56 y 1234.56. */
function ImportModal({ all, onClose, onDone }: { all: P[]; onClose: () => void; onDone: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast(); const [t, setT] = useState(''); const [busy, setBusy] = useState(false)
  const money = (s: string) => { let x = String(s).replace(/[^\d.,-]/g, ''); if (x.includes(',')) x = x.replace(/\./g, '').replace(',', '.'); const v = Math.round(parseFloat(x) * 100); return v > 0 ? v : 0 }
  const run = async () => {
    const rows = t.split('\n').map((l) => l.split(/[;\t]/).map((x) => x.trim())).filter((r) => r.length >= 5 && r[1])
    const seen = new Set<string>(); let n = 0, u = 0, skip = 0; setBusy(true)
    for (const r of rows) {
      const det = money(r[4]); if (!r[0] || seen.has(r[0]) || !det) { skip++; continue } seen.add(r[0])
      const cost = money(r[3]), stock = Math.max(0, parseFloat(r[5]) || 0), ex = all.find((p) => p.code === r[0])
      if (ex) { const { error } = await sb.from('products').update({ prices: { ...ex.prices, detal: det }, ...(cost ? { cost } : {}) }).eq('id', ex.id); if (error) { skip++; continue }
        if (stock !== Number(ex.stock)) await rpc('adjust_stock', { p_product: ex.id, p_mode: 'set', p_qty: stock, p_reason: 'Importación de lista' }).catch(() => {}); u++ }
      else { const { data, error } = await sb.from('products').insert({ company_id: co.id, code: r[0], name: r[1], category: r[2] || 'General', cost, prices: { detal: det, mayor: Math.round(det * 0.88) }, taxable: true, stock: 0, min_stock: 5 }).select('id').single()
        if (error) { skip++; continue } if (stock > 0) await rpc('adjust_stock', { p_product: (data as any).id, p_mode: 'in', p_qty: stock, p_reason: 'Importación de lista' }).catch(() => {}); n++ }
    }
    setBusy(false); if (!n && !u) return toast('No encontré filas válidas')
    toast(`${n} nuevos, ${u} actualizados${skip ? ', ' + skip + ' filas omitidas' : ''}`); onDone()
  }
  return <Modal title="Importar lista de productos" onClose={onClose} wide>
    <p style={{ margin: 0 }}>Copia desde Excel estas columnas (separadas por punto y coma o tabulación):</p><p className="cred" style={{ margin: 0 }}><code>código; nombre; categoría; costo; precio detal; existencia</code></p>
    <div className="field"><label htmlFor="imp-t">Lista</label><textarea id="imp-t" rows={8} value={t} onChange={(e) => setT(e.target.value)} placeholder={'2001;Galletas surtidas;Víveres;0,80;1,20;24\n2002;Jugo 1 L;Bebidas;1,10;1,60;18'} /></div>
    <p className="note">Si el código ya existe se actualizan costo, precio detal y existencia (queda en movimientos). Filas repetidas o sin precio se omiten.</p>
    <button className="btn big" onClick={run} disabled={busy || !t.trim()}>{busy ? 'Importando…' : 'Importar'}</button></Modal>
}
