import { useMemo, useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { usd, fdate } from '../../lib/format'
import { useLoad, Loading, Modal, Field, useToast } from '../../ui/kit'
import { cfg, idFmt } from '../../lib/country'
import { downloadXlsx } from '../../lib/files'
import { logExport } from '../../lib/data'

// Conteo físico de inventario (migración 037). `products` trae costo si el rol puede verlo; `qty(producto, bodega)` es la existencia actual.
type Prod = { id: string; code: string; barcode?: string | null; name: string; category?: string | null; active: boolean; cost?: number }
type WH = { id: string; name: string; branches: { name: string; is_main: boolean } | null }
const n = (x: any) => Number(x || 0), q = (x: number) => String(Math.round(x * 1000) / 1000).replace('.', ',')
const ST: Record<string, [string, string]> = { abierto: ['pri', 'Abierto'], aplicado: ['ok', 'Aplicado'], anulado: ['tag', 'Anulado'] }
const whName = (w?: WH) => w ? w.name + (w.branches && !w.branches.is_main ? ' · ' + w.branches.name : '') : '—'

async function loadCounts() {
  const r = await sb.from('stock_counts').select('id,number,warehouse_id,category,note,blind,status,created_at,closed_at,profiles!stock_counts_user_id_fkey(name),stock_count_items(count)').order('created_at', { ascending: false }).limit(100)
  if (r.error) throw new Error(r.error.message); return r.data as any[]
}

export default function Conteos({ products, whs, qty, costs, onClose, onApplied }: { products: Prod[]; whs: WH[]; qty: (p: string, w: string) => number; costs: boolean; onClose: () => void; onApplied: () => void }) {
  const toast = useToast(); const { data, error, reload } = useLoad(loadCounts, [])
  const [nw, setNw] = useState(false); const [cur, setCur] = useState<string | null>(null)
  const scope = (cat: string | null) => products.filter((p) => p.active && (!cat || p.category === cat))
  const k = data?.find((x) => x.id === cur)
  if (k) return <CountView k={k} wh={whs.find((w) => w.id === k.warehouse_id)} prods={scope(k.category)} qty={qty} costs={costs} onBack={() => { setCur(null); reload() }} onClose={onClose} onApplied={() => { onApplied(); reload() }} />
  return <Modal title="Conteos físicos" onClose={onClose} wide>
    <p className="note" style={{ margin: 0 }}>Cuenta lo que hay en una bodega y compáralo con el sistema. Se puede seguir vendiendo mientras se cuenta: al aplicar se corrige solo la diferencia de cada producto contra lo que decía el sistema cuando se contó.</p>
    <div className="tools"><button className="btn" onClick={() => setNw(true)}>+ Nuevo conteo</button></div>
    {!data ? <Loading error={error} /> : <div className="scroll"><table><thead><tr><th>Número</th><th>Bodega</th><th>Productos</th><th>Avance</th><th>Estado</th></tr></thead><tbody>
      {data.map((x) => <tr key={x.id} className="click" onClick={() => setCur(x.id)}><td><b>{x.number}</b><br /><span className="sub">{fdate(x.created_at)} · {x.profiles?.name}</span></td><td>{whName(whs.find((w) => w.id === x.warehouse_id))}</td>
        <td>{x.category || 'Todos'}{x.blind && <span className="sub"> · a ciegas</span>}</td><td className="sub">{n(x.stock_count_items?.[0]?.count)} de {scope(x.category).length} contados</td><td><span className={'badge ' + ST[x.status][0]}>{ST[x.status][1]}</span></td></tr>)}
      {!data.length && <tr><td colSpan={5} className="empty">Aún no hay conteos.</td></tr>}</tbody></table></div>}
    {nw && <NewCount whs={whs} cats={[...new Set(products.filter((p) => p.active && p.category).map((p) => p.category as string))].sort()} onClose={() => setNw(false)}
      onDone={(id) => { setNw(false); reload(); setCur(id); toast('Conteo abierto') }} />}
  </Modal>
}

function NewCount({ whs, cats, onClose, onDone }: { whs: WH[]; cats: string[]; onClose: () => void; onDone: (id: string) => void }) {
  const toast = useToast(); const [w, setW] = useState(whs[0]?.id || ''); const [cat, setCat] = useState(''); const [note, setNote] = useState(''); const [blind, setBlind] = useState(true); const [busy, setBusy] = useState(false)
  const save = async () => { setBusy(true); try { const r = await rpc<any>('open_stock_count', { p: { warehouse_id: w, category: cat || null, note: note.trim() || null, blind } }); onDone(r.id) } catch (e: any) { toast(e.message); setBusy(false) } }
  return <Modal title="Nuevo conteo físico" onClose={onClose}>
    <div className="fgrid">{whs.length > 1 && <Field label="Bodega" id="cf-w"><select id="cf-w" value={w} onChange={(e) => setW(e.target.value)}>{whs.map((x) => <option key={x.id} value={x.id}>{whName(x)}</option>)}</select></Field>}
      <Field label="Productos a contar" id="cf-c"><select id="cf-c" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Todos los productos activos</option>{cats.map((c) => <option key={c} value={c}>Categoría {c}</option>)}</select></Field>
      <Field label="Nota (opcional)" id="cf-n" full><input id="cf-n" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: cierre de mes" /></Field></div>
    <label className="check"><input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} /> Conteo a ciegas: quien cuenta no ve la existencia del sistema</label>
    <button className="btn big" onClick={save} disabled={busy}>Abrir conteo</button></Modal>
}

function CountView({ k, wh, prods, qty, costs, onBack, onClose, onApplied }: { k: any; wh?: WH; prods: Prod[]; qty: (p: string, w: string) => number; costs: boolean; onBack: () => void; onClose: () => void; onApplied: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast(); const open = k.status === 'abierto'
  const { data: items, reload } = useLoad(async () => { const r = await sb.from('stock_count_items').select('product_id,counted,expected').eq('count_id', k.id); if (r.error) throw new Error(r.error.message)
    return new Map((r.data as any[]).map((x) => [x.product_id, { counted: n(x.counted), expected: n(x.expected) }])) }, [k.id])
  const [tab, setTab] = useState<'contar' | 'revisar'>(open ? 'contar' : 'revisar'); const [s, setS] = useState(''); const [only, setOnly] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false)
  const rows = useMemo(() => prods.map((p) => { const it = items?.get(p.id); return { p, it, diff: it ? it.counted - it.expected : 0 } }), [prods, items])
  if (!items) return <Modal title={'Conteo ' + k.number} onClose={onClose} wide><Loading /></Modal>
  const done = rows.filter((r) => r.it), diffs = done.filter((r) => r.diff !== 0)
  const val = (r: any) => Math.round(r.diff * n(r.p.cost)), miss = diffs.filter((r) => r.diff < 0), over = diffs.filter((r) => r.diff > 0)
  const save = async (p: Prod, raw: string) => { const v = raw.trim() === '' ? null : parseFloat(raw.replace(',', '.'))
    if (v !== null && (isNaN(v) || v < 0)) return toast('Cantidad inválida')
    try { await rpc('set_count_item', { p_count: k.id, p_product: p.id, p_qty: v }); setDraft((d) => { const x = { ...d }; delete x[p.id]; return x }); reload() } catch (e: any) { toast(e.message) } }
  const term = s.trim().toLowerCase()
  const shown = rows.filter((r) => !term || r.p.code.toLowerCase() === term || (r.p.barcode || '').toLowerCase() === term || r.p.name.toLowerCase().includes(term) || r.p.code.toLowerCase().includes(term))
  const onSearch = (e: React.KeyboardEvent) => { if (e.key !== 'Enter') return; const hit = rows.find((r) => r.p.code.toLowerCase() === term || (r.p.barcode || '').toLowerCase() === term) || (shown.length === 1 ? shown[0] : null)
    if (hit) (document.getElementById('cq-' + hit.p.id) as HTMLInputElement | null)?.focus() }
  const apply = async () => { if (!confirm(`¿Aplicar el conteo ${k.number}? Se ajustará la existencia de ${diffs.length} producto${diffs.length === 1 ? '' : 's'} en ${whName(wh)}. Los ${rows.length - done.length} sin contar no cambian.`)) return
    setBusy(true); try { await rpc('apply_stock_count', { p_count: k.id }); toast(`Conteo ${k.number} aplicado: existencia actualizada`); onApplied(); onBack() } catch (e: any) { toast(e.message); setBusy(false) } }
  const cancel = async () => { if (!confirm(`¿Anular el conteo ${k.number}? No se cambia la existencia.`)) return
    setBusy(true); try { await rpc('cancel_stock_count', { p_count: k.id }); toast(`Conteo ${k.number} anulado`); onBack() } catch (e: any) { toast(e.message); setBusy(false) } }
  const xls = async () => { logExport('el conteo físico ' + k.number)
    await downloadXlsx(`Conteo ${k.number} ${co.name}`, ['Código', 'Producto', 'Categoría', 'Sistema al contar', 'Contado', 'Diferencia', ...(costs ? ['Diferencia a costo'] : [])],
      rows.map((r) => [r.p.code, r.p.name, r.p.category || '', r.it ? r.it.expected : 'sin contar', r.it ? r.it.counted : '', r.it ? r.diff : '', ...(costs ? [r.it ? val(r) / 100 : ''] : [])]), [12, 32, 16, 14, 12, 12, 16]) }
  const list = only ? diffs : rows
  return <Modal title={'Conteo ' + k.number + ' · ' + whName(wh)} onClose={onClose} wide>
    <p style={{ margin: 0 }}><button className="link" onClick={onBack}>← Todos los conteos</button> · <span className={'badge ' + ST[k.status][0]}>{ST[k.status][1]}</span> · {k.category ? 'Categoría ' + k.category : 'Todos los productos'} · <b>{done.length} de {rows.length} contados</b>{k.note && <span className="sub"> · {k.note}</span>}</p>
    {open && <div className="chips"><button className={'chip' + (tab === 'contar' ? ' on' : '')} onClick={() => setTab('contar')}>Contar</button><button className={'chip' + (tab === 'revisar' ? ' on' : '')} onClick={() => setTab('revisar')}>Revisar diferencias</button></div>}
    {tab === 'contar' ? <>
      <Field label="Buscar por código, código de barras o nombre (Enter salta a la cantidad)" id="cf-q"><input id="cf-q" autoFocus value={s} onChange={(e) => setS(e.target.value)} onKeyDown={onSearch} /></Field>
      <div className="scroll" style={{ maxHeight: '55vh' }}><table><thead><tr><th>Código</th><th>Producto</th>{!k.blind && <th className="r">Sistema</th>}<th className="r">Contado</th></tr></thead><tbody>
        {shown.map((r) => <tr key={r.p.id}><td className="sub">{r.p.code}</td><td>{r.p.name}{r.it && <span className="badge ok" style={{ marginLeft: 6 }}>contado</span>}</td>
          {!k.blind && <td className="r">{q(qty(r.p.id, k.warehouse_id))}</td>}
          <td className="r"><input id={'cq-' + r.p.id} type="number" min={0} step="any" inputMode="decimal" style={{ width: 100 }} value={draft[r.p.id] ?? (r.it ? String(r.it.counted) : '')}
            onChange={(e) => setDraft({ ...draft, [r.p.id]: e.target.value })} onBlur={(e) => { if (draft[r.p.id] !== undefined) save(r.p, e.target.value) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); (document.getElementById('cf-q') as HTMLInputElement | null)?.select() } }} /></td></tr>)}
        {!shown.length && <tr><td colSpan={4} className="empty">Ningún producto coincide.</td></tr>}</tbody></table></div>
      <p className="note" style={{ margin: 0 }}>Cada cantidad se guarda al salir de la casilla. Deja vacía la casilla para quitar un producto del conteo. Varias personas pueden contar a la vez.</p>
    </> : <>
      <div className="kpis"><div className="kpi"><small>Faltantes</small><span className="num" style={miss.length ? { color: 'var(--red)' } : undefined}>{miss.length}</span><em>{q(-miss.reduce((a, r) => a + r.diff, 0))} unidades{costs && ' · ' + usd(-miss.reduce((a, r) => a + val(r), 0))}</em></div>
        <div className="kpi"><small>Sobrantes</small><span className="num">{over.length}</span><em>{q(over.reduce((a, r) => a + r.diff, 0))} unidades{costs && ' · ' + usd(over.reduce((a, r) => a + val(r), 0))}</em></div>
        <div className="kpi"><small>Sin contar</small><span className="num">{rows.length - done.length}</span><em>no se modifican</em></div></div>
      <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Solo productos con diferencia</label>
      <div className="inv-doc"><div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}><div><h2>{co.name}</h2><div>{cfg().idShort} {idFmt(co.rif)}</div></div>
        <div style={{ textAlign: 'right' }}><b>CONTEO FÍSICO {k.number}</b><br />{whName(wh)} · {k.category || 'todos los productos'}<br />Abierto {fdate(k.created_at)}{k.closed_at && <> · {k.status} {fdate(k.closed_at)}</>}</div></div>
        <table style={{ marginTop: 10 }}><thead><tr><th>Código</th><th>Producto</th><th className="r">Sistema al contar</th><th className="r">Contado</th><th className="r">Diferencia</th>{costs && <th className="r">A costo</th>}</tr></thead><tbody>
          {list.map((r) => <tr key={r.p.id}><td>{r.p.code}</td><td>{r.p.name}</td>{r.it ? <><td className="r">{q(r.it.expected)}</td><td className="r">{q(r.it.counted)}</td>
            <td className="r" style={r.diff < 0 ? { color: 'var(--red)' } : undefined}><b>{r.diff > 0 ? '+' : ''}{q(r.diff)}</b></td>{costs && <td className="r">{r.diff ? usd(val(r)) : '—'}</td>}</> : <td colSpan={costs ? 4 : 3} className="sub r">sin contar</td>}</tr>)}
          {!list.length && <tr><td colSpan={6} className="empty">Sin diferencias.</td></tr>}</tbody></table></div>
      <div className="tools">{open && <button className="btn" onClick={apply} disabled={busy || !done.length}>Aplicar conteo</button>}
        <button className="btn ghost" onClick={xls}>Descargar Excel</button><button className="btn ghost" onClick={() => { try { window.print() } catch { toast('La impresión no está disponible') } }}>Imprimir / Guardar PDF</button>
        {open && <button className="btn ghost" onClick={cancel} disabled={busy}>Anular conteo</button>}</div>
    </>}
  </Modal>
}
