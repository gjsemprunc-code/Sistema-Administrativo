import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { usd, fdate } from '../../lib/format'
import { useLoad, Loading, Modal, Field, useToast } from '../../ui/kit'
import { downloadXlsx, readTable } from '../../lib/files'
import { logExport, b64, fetchAll } from '../../lib/data'
import Activity from '../../ui/Activity'
import { logoUrl, productImgUrl, uploadProductImage, removeProductImage } from '../../lib/logo'
import { isCL, grossOf, netOf, cfg, idFmt } from '../../lib/country'
import { can } from '../../lib/menus'
import Conteos from './Conteos'

type P = { id: string; code: string; barcode: string | null; name: string; category: string; prices: Record<string, number>; taxable: boolean; stock: number; min_stock: number; active: boolean; cost?: number; image_path?: string | null }

async function load(admin: boolean) {
  const p = await sb.from('products').select('id,code,barcode,name,category,prices,taxable,stock,min_stock,active,image_path').order('name')
  if (p.error) throw new Error(p.error.message)
  const list = p.data as P[]
  if (admin) { const c = await rpc<{ id: string; cost: number }[]>('product_costs'); const m = new Map(c.map((x) => [x.id, Number(x.cost)])); list.forEach((x) => x.cost = m.get(x.id) ?? 0) }
  return list
}
type WH = { id: string; name: string; branch_id: string; is_main: boolean; active: boolean; branches: { name: string; is_main: boolean } | null }
/** Bodegas y existencia por bodega. */
async function loadWh() {
  const [w, s] = await Promise.all([sb.from('warehouses').select('id,name,branch_id,is_main,active,branches(name,is_main)').order('name'), fetchAll<{ product_id: string; warehouse_id: string; qty: number }>(() => sb.from('product_stock').select('product_id,warehouse_id,qty'))])
  if (w.error) throw new Error(w.error.message)
  const whs = (w.data as unknown as WH[]).sort((a, b) => Number(!!b.branches?.is_main) - Number(!!a.branches?.is_main) || Number(b.is_main) - Number(a.is_main) || a.name.localeCompare(b.name))
  const m = new Map(s.map((x) => [x.product_id + ':' + x.warehouse_id, Number(x.qty)]))
  return { whs, main: whs.find((x) => x.is_main && x.branches?.is_main)?.id || whs[0]?.id, qty: (pid: string, wid: string) => m.get(pid + ':' + wid) || 0 }
}
const cents = (v: string) => Math.round((parseFloat(String(v).replace(',', '.')) || 0) * 100)
/** % de ganancia sobre el costo (ambos netos, en centavos). Nulo si no se puede calcular. */
const markupOf = (netPrice: number, cost: number) => (cost > 0 && netPrice > 0 ? (netPrice / cost - 1) * 100 : null)
const pct1 = (x: number) => String(Math.round(x * 10) / 10)
/** Precio de venta (como se escribe en pantalla: con IVA en Chile) a partir del costo y el % de ganancia. */
const priceFrom = (cost: number, pct: number, taxable: boolean, iva: number) => {
  let g = grossOf(Math.round(cost * (1 + pct / 100)), taxable, iva); if (isCL()) g = Math.round(g / 100) * 100
  return (g / 100).toFixed(isCL() ? 0 : 2)
}

export default function Inventario() {
  const { me } = useSession(); const co = me!.company!; // qué ve y hace cada rol: costos, productos, existencia; eliminar solo el administrador
  const costs = can(me, 'costos'), prod = can(me, 'productos'), stockOk = can(me, 'existencia'), admin = can(me, 'todo'); const toast = useToast()
  const { data: raw, error, reload: reloadP } = useLoad(() => load(costs), [])
  const { data: loc, reload: reloadW } = useLoad(loadWh, []); const [wh, setWh] = useState('')
  const reload = () => { reloadP(); reloadW() }
  const whs = (loc?.whs || []).filter((w) => w.active), multi = whs.length > 1
  // con una bodega elegida, la existencia que se muestra (y se exporta) es la de esa bodega
  const data = raw && (wh && loc ? raw.map((p) => ({ ...p, stock: loc.qty(p.id, wh) })) : raw)
  const target = wh || loc?.main || ''
  const forWh = (w: string) => (raw && loc ? raw.map((p) => ({ ...p, stock: loc.qty(p.id, w) })) : raw || [])
  const [q, setQ] = useState(''); const [f, setF] = useState('todos'); const [edit, setEdit] = useState<P | 'new' | null>(null); const [adj, setAdj] = useState<P | null>(null)
  const [tr, setTr] = useState<P | null>(null); const [moves, setMoves] = useState(false); const [imp, setImp] = useState(false); const [pdf, setPdf] = useState(false); const [cnt, setCnt] = useState(false)
  const [sel, setSel] = useState<Set<string>>(new Set()); const [busyDel, setBusyDel] = useState(false)
  if (!data) return <Loading error={error} />
  const act = data.filter((p) => p.active), low = act.filter((p) => Number(p.stock) <= Number(p.min_stock))
  const ql = q.toLowerCase().trim()
  const list = data.filter((p) => (f === 'inactivos' ? !p.active : p.active) && (f !== 'bajo' || Number(p.stock) <= Number(p.min_stock)) && (!ql || `${p.name} ${p.code} ${p.barcode || ''} ${p.category}`.toLowerCase().includes(ql)))
  const picked = list.filter((p) => sel.has(p.id)), allOn = list.length > 0 && picked.length === list.length
  const pick = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const del = async (rows: P[]) => {
    if (!rows.length || busyDel) return
    const what = rows.length === 1 ? `el producto "${rows[0].name}"` : `${rows.length} productos`
    if (!window.confirm(`¿Eliminar ${what}? Esta acción no se puede deshacer.\n\nLos que ya tengan ventas, compras o devoluciones no se borran: se desactivan para no dañar esos documentos.`)) return
    setBusyDel(true)
    try {
      const r = await rpc<{ deleted: number; deactivated: number; images: string[] }>('delete_products', { p_ids: rows.map((p) => p.id) })
      if (r.images?.length) await sb.storage.from('productos').remove(r.images).catch(() => {})
      toast([r.deleted ? `${r.deleted} eliminado${r.deleted === 1 ? '' : 's'}` : '', r.deactivated ? `${r.deactivated} desactivado${r.deactivated === 1 ? '' : 's'} porque ya tiene${r.deactivated === 1 ? '' : 'n'} ventas o compras` : ''].filter(Boolean).join(' · ') || 'No había nada que eliminar')
      setSel(new Set()); reload()
    } catch (e: any) { toast(e.message) } finally { setBusyDel(false) }
  }
  const toggle = async (p: P) => { const { error } = await sb.from('products').update({ active: !p.active }).eq('id', p.id); if (error) return toast(error.message); toast(p.active ? 'Producto desactivado: ya no aparece en la venta' : 'Producto activado'); reload() }
  const exportXlsx = async (rows: P[]) => {
    const lists = co.price_lists
    try {
      await downloadXlsx(`Inventario ${co.name} ${new Date().toISOString().slice(0, 10)}`,
        ['Código', 'Código de barras', 'Producto', 'Categoría', 'Existencia', 'Mínimo', 'Costo $', ...lists.map((l) => 'Precio ' + l.name + (isCL() ? ' $ (con IVA)' : ' $')), '% ganancia detal', 'IVA', 'Estado'],
        rows.map((p) => [p.code, p.barcode || '', p.name, p.category, Number(p.stock), Number(p.min_stock), (p.cost || 0) / 100, ...lists.map((l) => p.prices[l.key] != null ? grossOf(p.prices[l.key], p.taxable, Number(co.iva)) / 100 : null), (() => { const m = markupOf(p.prices.detal || 0, p.cost || 0); return m == null ? null : Math.round(m * 10) / 10 })(), p.taxable ? co.iva + '%' : 'Exento', p.active ? 'Activo' : 'Inactivo']),
        [12, 16, 34, 16, 11, 9, 10, ...lists.map(() => 13), 12, 9, 10])
      await logExport('el inventario a Excel', rows.length); toast('Descargando inventario en Excel')
    } catch (e: any) { toast('No se pudo exportar: ' + (e.message || e)) }
  }
  return <>
    {costs && <div className="kpis">
      <div className="kpi hi"><small>Inventario valorizado (a costo)</small><span className="num">{usd(act.reduce((a, p) => a + Number(p.stock) * (p.cost || 0), 0))}</span><em>{act.length} productos activos</em></div>
      <div className="kpi"><small>A precio de venta (detal)</small><span className="num">{usd(act.reduce((a, p) => a + Number(p.stock) * (p.prices.detal || 0), 0))}</span><em>sin IVA</em></div>
      <div className="kpi"><small>Por agotarse</small><span className="num">{low.length}</span><em>{low.slice(0, 3).map((p) => p.name).join(', ') || 'todo en orden'}</em></div></div>}
    <div className="tools"><input className="search" placeholder="Buscar por nombre, código o categoría…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar en inventario" />
      {multi && <select className="inp" style={{ width: 'auto', flex: '0 0 auto', maxWidth: 280 }} aria-label="Bodega" value={wh} onChange={(e) => setWh(e.target.value)}><option value="">Todas las bodegas (total)</option>{whs.map((w) => <option key={w.id} value={w.id}>{w.name}{w.branches && !w.branches.is_main ? ' · ' + w.branches.name : ''}</option>)}</select>}
      <div className="chips"><button className={'chip' + (f === 'todos' ? ' on' : '')} onClick={() => setF('todos')}>Todos</button><button className={'chip' + (f === 'bajo' ? ' on' : '')} onClick={() => setF('bajo')}>Por agotarse ({low.length})</button>
        {prod && <button className={'chip' + (f === 'inactivos' ? ' on' : '')} onClick={() => setF('inactivos')}>Inactivos ({data.length - act.length})</button>}</div>
      {prod && <><button className="btn" onClick={() => setEdit('new')}>+ Producto</button>{stockOk && <button className="btn ghost" onClick={() => setImp(true)}>Importar lista</button>}<button className="btn ghost" onClick={() => setMoves(true)}>Movimientos</button>{stockOk && <button className="btn ghost" onClick={() => setCnt(true)}>Conteos físicos</button>}
        <button className="btn ghost" onClick={() => exportXlsx(list)} disabled={!list.length}>Exportar Excel</button><button className="btn ghost" onClick={() => setPdf(true)} disabled={!list.length}>PDF / Imprimir</button>
        {admin && picked.length > 0 && <button className="btn red" onClick={() => del(picked)} disabled={busyDel}>{busyDel ? 'Eliminando…' : `Eliminar seleccionados (${picked.length})`}</button>}</>}</div>
    <div className="scroll"><table><thead><tr>{admin && <th className="ck"><input type="checkbox" aria-label="Seleccionar todos" checked={allOn} disabled={!list.length} onChange={() => setSel(allOn ? new Set() : new Set(list.map((p) => p.id)))} /></th>}<th>Código</th><th>Producto</th><th className="hide-s">Categoría</th><th className="r">Existencia</th>{costs && <th className="r">Costo</th>}<th className="r">Precio detal</th><th className="r hide-s">IVA</th>{prod && <th />}</tr></thead><tbody>
      {list.map((p) => <tr key={p.id} className={sel.has(p.id) ? 'sel' : undefined}>{admin && <td className="ck"><input type="checkbox" aria-label={'Seleccionar ' + p.name} checked={sel.has(p.id)} onChange={() => pick(p.id)} /></td>}<td className="sub">{p.code}{p.barcode && <><br />{p.barcode}</>}</td><td><span className="prodcell">{p.image_path ? <img className="thumb sm" src={productImgUrl(p.image_path)} alt="" loading="lazy" /> : <span className="thumb sm empty" />}<b>{p.name}</b></span></td><td className="hide-s sub">{p.category}</td>
        <td className="r">{Number(p.stock) <= Number(p.min_stock) ? <span className="badge red">{Number(p.stock)}</span> : Number(p.stock)}</td>{costs && <td className="r">{usd(p.cost || 0)}</td>}
        <td className="r">{usd(grossOf(p.prices.detal || 0, p.taxable, Number(co.iva)))}</td><td className="r hide-s sub">{!Number(co.iva) ? '—' : p.taxable ? co.iva + '%' : 'Exento'}</td>
        {prod && <td className="r">{stockOk && <><button className="btn sm ghost" onClick={() => setAdj(p)}>Ajustar</button> {multi && <><button className="btn sm ghost" onClick={() => setTr(p)}>Trasladar</button> </>}</>}<button className="btn sm ghost" onClick={() => setEdit(p)}>Editar</button> <button className="btn sm ghost" onClick={() => toggle(p)}>{p.active ? 'Desactivar' : 'Activar'}</button>{admin && <> <button className="btn sm ghost danger" onClick={() => del([p])} disabled={busyDel}>Eliminar</button></>}</td>}</tr>)}
      {!list.length && <tr><td colSpan={9} className="empty">{data.length ? 'No hay productos que coincidan.' : 'Aún no hay productos.' + (prod ? ' Agrega el primero o importa tu lista desde Excel.' : '')}</td></tr>}</tbody></table></div>
    {edit && <ProductModal p={edit === 'new' ? null : edit} all={data} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload() }} />}
    {adj && loc && <AdjustModal p={adj} whs={whs} start={target} qty={loc.qty} onClose={() => setAdj(null)} onDone={() => { setAdj(null); reload() }} />}
    {tr && loc && <TransferModal p={tr} whs={whs} start={target} qty={loc.qty} onClose={() => setTr(null)} onDone={() => { setTr(null); reload() }} />}
    {moves && <MovesModal onClose={() => setMoves(false)} />}
    {cnt && raw && loc && <Conteos products={raw} whs={whs} qty={loc.qty} costs={costs} onClose={() => setCnt(false)} onApplied={reload} />}
    {pdf && <PrintModal list={list} onClose={() => setPdf(false)} />}
    {imp && <ImportModal all={forWh(target)} wh={target} whName={whs.find((w) => w.id === target)?.name} multi={multi} onClose={() => setImp(false)} onDone={() => { setImp(false); reload() }} />}
  </>
}

function ProductModal({ p, all, onClose, onDone }: { p: P | null; all: P[]; onClose: () => void; onDone: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast(); const cats = [...new Set(all.map((x) => x.category))]
  // inventario y compras: ponen el precio al crear, pero no cambian el de un producto existente
  const lockP = !!p && !can(me, 'precios'), stockOk = can(me, 'existencia')
  const [f, setF] = useState({ code: p?.code || String(1000 + all.length), barcode: p?.barcode || '', name: p?.name || '', category: p?.category || cats[0] || 'General', taxable: p ? p.taxable : true,
    cost: p ? ((p.cost || 0) / 100).toFixed(isCL() ? 0 : 2) : '', min: String(p?.min_stock ?? 5), stock: '0', prices: Object.fromEntries(co.price_lists.map((l) => [l.key, p?.prices[l.key] != null ? (grossOf(p.prices[l.key], p.taxable, Number(co.iva)) / 100).toFixed(isCL() ? 0 : 2) : ''])) as Record<string, string>,
    margin: (() => { const m = p ? markupOf(p.prices.detal || 0, p.cost || 0) : null; return m == null ? '' : pct1(m) })() })
  const iva = Number(co.iva)
  type F = typeof f
  const [init] = useState(f)
  const priceChanged = !!p && (f.cost !== init.cost || f.taxable !== init.taxable || co.price_lists.some((l) => f.prices[l.key] !== init.prices[l.key]))
  // Lo último que escribieron (el % o el precio detal) manda: al cambiar el costo o el IVA se recalcula el otro.
  const [lock, setLock] = useState<'margin' | 'price'>('price')
  const withPrice = (n: F): F => { const c = cents(n.cost), m = parseFloat(n.margin.replace(',', '.')); return c > 0 && n.margin.trim() !== '' && m > -100 ? { ...n, prices: { ...n.prices, detal: priceFrom(c, m, n.taxable, iva) } } : n }
  const withMargin = (n: F): F => { const m = markupOf(netOf(cents(n.prices.detal), n.taxable, iva), cents(n.cost)); return { ...n, margin: m == null ? '' : pct1(m) } }
  const [busy, setBusy] = useState(false); const [img, setImg] = useState<File | 'quitar' | null>(null); const [why, setWhy] = useState(''); const [hist, setHist] = useState(false)
  const preview = img instanceof File ? URL.createObjectURL(img) : img === 'quitar' ? '' : productImgUrl(p?.image_path)
  const save = async () => {
    const det = cents(f.prices.detal); if (!f.name.trim() || det <= 0) return toast('Nombre y precio detal son obligatorios')
    if (!f.code.trim()) return toast('Escribe el código'); if (cents(f.cost) < 0 || parseFloat(f.min) < 0) return toast('El costo y el mínimo no pueden ser negativos')
    const bar = f.barcode.replace(/\s/g, '') || null
    if (all.some((x) => x.id !== p?.id && x.code === f.code.trim())) return toast('Ya existe un producto con el código ' + f.code)
    if (bar && all.some((x) => x.id !== p?.id && (x.barcode === bar || x.code === bar))) return toast('Ese código de barras ya está en otro producto')
    // una lista que no se tocó conserva su valor exacto (convertir con IVA → neto → con IVA puede mover centavos)
    const prices: Record<string, number> = {}; co.price_lists.forEach((l) => { const same = p && p.prices[l.key] != null && f.taxable === p.taxable && f.prices[l.key] === init.prices[l.key]; const v = same ? p!.prices[l.key] : netOf(cents(f.prices[l.key]), f.taxable, Number(co.iva)); if (v > 0) prices[l.key] = v })
    const row = { code: f.code.trim(), barcode: bar, name: f.name.trim(), category: f.category.trim() || 'General', taxable: f.taxable, cost: cents(f.cost), ...(lockP ? {} : { prices }), min_stock: parseFloat(f.min) || 0 }
    setBusy(true)
    const upd = p && sb.from('products').update(row).eq('id', p.id); if (upd && why.trim()) upd.setHeader('x-motivo', b64(why.trim().slice(0, 300)))
    const r = upd ? await upd : await sb.from('products').insert({ ...row, company_id: co.id, stock: 0 }).select('id').single()
    if (r.error) { setBusy(false); return toast(/duplicate|unique/i.test(r.error.message) ? 'Código o código de barras repetido' : r.error.message) }
    const ini = parseFloat(f.stock) || 0
    const pid = p ? p.id : (r.data as any).id
    if (!p && ini > 0) await rpc('adjust_stock', { p_product: pid, p_mode: 'in', p_qty: ini, p_reason: 'Existencia inicial' }).catch((e) => toast(e.message))
    if (img instanceof File) { try { await uploadProductImage(co.id, pid, img) } catch (e: any) { toast('Producto guardado, pero la foto no se subió: ' + e.message); onDone(); return } }
    else if (img === 'quitar' && p?.image_path) await removeProductImage(pid).catch((e) => toast(e.message))
    if (row.cost > det) toast('Aviso: el costo es mayor que el precio detal'); else toast('Producto guardado')
    onDone()
  }
  return <Modal title={p ? 'Editar producto' : 'Nuevo producto'} onClose={onClose} wide><div className="fgrid">
    <Field label="Código" id="ep-c"><input id="ep-c" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
    <Field label="Código de barras (opcional)" id="ep-b"><input id="ep-b" inputMode="numeric" maxLength={20} placeholder="Escanéalo aquí" value={f.barcode} onChange={(e) => setF({ ...f, barcode: e.target.value })} /></Field>
    <Field label="Nombre" id="ep-n"><input id="ep-n" maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <Field label="Categoría" id="ep-k"><input id="ep-k" list="catlist" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /><datalist id="catlist">{cats.map((c) => <option key={c} value={c} />)}</datalist></Field>
    {Number(co.iva) > 0 ? <Field label="IVA" id="ep-t"><select id="ep-t" disabled={lockP} value={f.taxable ? '1' : '0'} onChange={(e) => { const n = { ...f, taxable: e.target.value === '1' }; setF(lock === 'margin' ? withPrice(n) : withMargin(n)) }}><option value="1">Gravado ({co.iva}%)</option><option value="0">Exento de IVA</option></select></Field>
      : <Field label="IVA" id="ep-t"><input id="ep-t" disabled value="El comercio no cobra IVA" /></Field>}
    <Field label={isCL() ? 'Costo neto ($)' : 'Costo ($)'} id="ep-co"><input id="ep-co" type="number" min={0} step={isCL() ? 1 : 0.01} inputMode={isCL() ? 'numeric' : 'decimal'} value={f.cost} onChange={(e) => { const n = { ...f, cost: e.target.value }; setF(lock === 'margin' && !lockP ? withPrice(n) : withMargin(n)) }} /></Field>
    <Field label="% de ganancia" id="ep-mg"><input id="ep-mg" disabled={lockP} type="number" step="0.1" inputMode="decimal" placeholder={cents(f.cost) > 0 ? 'Ej.: 30' : 'Primero el costo'} value={f.margin} onChange={(e) => { setLock('margin'); setF(withPrice({ ...f, margin: e.target.value })) }} /></Field>
    {co.price_lists.map((l) => <Field key={l.key} label={`Precio ${l.name} ($${isCL() ? ', con IVA' : ''})`} id={'ep-l-' + l.key}><input id={'ep-l-' + l.key} disabled={lockP} type="number" min={0} step={isCL() ? 1 : 0.01} inputMode={isCL() ? 'numeric' : 'decimal'} value={f.prices[l.key]} onChange={(e) => { const n = { ...f, prices: { ...f.prices, [l.key]: e.target.value } }; if (l.key === 'detal') { setLock('price'); setF(withMargin(n)) } else setF(n) }} /></Field>)}
    {lockP && <p className="note" style={{ gridColumn: '1/-1', margin: 0 }}>Los precios de venta los cambia el administrador.</p>}
    {!p && stockOk && <Field label="Existencia inicial" id="ep-s"><input id="ep-s" type="number" min={0} step="1" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} /></Field>}
    <div className="field" style={{ gridColumn: '1/-1' }}><label>Foto del producto (opcional)</label><div className="logo-pick">
      <div className="lp-prev">{preview ? <img src={preview} alt="Foto del producto" /> : <span>Sin foto</span>}</div>
      <div className="tools" style={{ margin: 0 }}><label className="btn ghost" style={{ cursor: 'pointer' }}>{preview ? 'Cambiar foto' : 'Agregar foto'}<input type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Foto del producto" onChange={(e) => { const x = e.target.files?.[0]; if (x) setImg(x); e.target.value = '' }} /></label>
        {preview && <button type="button" className="btn ghost" onClick={() => setImg(p?.image_path ? 'quitar' : null)}>Quitar foto</button>}</div></div></div>
    <Field label="Avisarme cuando queden" id="ep-m"><input id="ep-m" type="number" min={0} step="1" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field>
    {p && priceChanged && <Field label="Motivo del cambio de precio o costo (opcional)" id="ep-why"><input id="ep-why" maxLength={300} placeholder="Ej.: alza del proveedor, oferta de temporada" value={why} onChange={(e) => setWhy(e.target.value)} /></Field>}</div>
    {cents(f.prices.detal) > 0 && (() => { const n = netOf(cents(f.prices.detal), f.taxable, iva), c = cents(f.cost), m = markupOf(n, c)
      return <p className="note" id="ep-gan">{m == null ? 'Escribe el costo y el % de ganancia para calcular el precio detal automáticamente.' : <>Ganancia por unidad: <b>{usd(n - c)}</b> · {pct1(m)}% sobre el costo · {Math.round((n - c) / n * 100)}% del precio de venta{isCL() ? ' (montos netos, sin IVA)' : ''}</>}</p> })()}
    <button className="btn big" onClick={save} disabled={busy}>Guardar producto</button>
    {p && can(me, 'todo') && <div style={{ marginTop: 14 }}><button type="button" className="link" onClick={() => setHist(!hist)}>{hist ? 'Ocultar historial de cambios' : 'Ver historial de precios y cambios'}</button>{hist && <div style={{ marginTop: 8 }}><Activity entity="producto" entityId={p.id} limit={50} /></div>}</div>}</Modal>
}

type Qty = (pid: string, wid: string) => number
const whLabel = (w: WH) => w.name + (w.branches && !w.branches.is_main ? ' · ' + w.branches.name : '')

function AdjustModal({ p, whs, start, qty: q0, onClose, onDone }: { p: P; whs: WH[]; start: string; qty: Qty; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [w, setW] = useState(start); const [mode, setMode] = useState('in'); const [qty, setQty] = useState(''); const [reason, setReason] = useState('Conteo de inventario'); const [busy, setBusy] = useState(false)
  const save = async () => { const q = parseFloat(qty); if (!(q >= 0) || qty === '') return toast('Escribe la cantidad'); setBusy(true)
    try { const n = await rpc('adjust_stock', { p_product: p.id, p_mode: mode, p_qty: q, p_reason: reason, p_warehouse: w || null }); toast(`Existencia de ${p.name}${whs.length > 1 ? ' en ' + (whs.find((x) => x.id === w)?.name || '') : ''}: ${Number(n)}`); onDone() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <Modal title="Ajustar existencia" onClose={onClose}><p style={{ margin: 0 }}><b>{p.name}</b> · hay {q0(p.id, w)} und{whs.length > 1 ? ' en esta bodega' : ''}</p><div className="fgrid">
    {whs.length > 1 && <Field label="Bodega" id="aj-w" full><select id="aj-w" value={w} onChange={(e) => setW(e.target.value)}>{whs.map((x) => <option key={x.id} value={x.id}>{whLabel(x)} ({q0(p.id, x.id)} und)</option>)}</select></Field>}
    <Field label="Tipo" id="aj-t"><select id="aj-t" value={mode} onChange={(e) => setMode(e.target.value)}><option value="in">Entrada (+)</option><option value="out">Salida (−)</option><option value="set">Conteo físico (fijar)</option></select></Field>
    <Field label="Cantidad" id="aj-q"><input id="aj-q" type="number" min={0} step="1" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
    <Field label="Motivo" id="aj-n" full><select id="aj-n" value={reason} onChange={(e) => setReason(e.target.value)}>{['Conteo de inventario', 'Merma o daño', 'Producto vencido', 'Uso interno', 'Devolución a proveedor', 'Otro'].map((r) => <option key={r}>{r}</option>)}</select></Field></div>
    <button className="btn big" onClick={save} disabled={busy}>Guardar ajuste</button></Modal>
}

function TransferModal({ p, whs, start, qty, onClose, onDone }: { p: P; whs: WH[]; start: string; qty: Qty; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [from, setFrom] = useState(start); const [to, setTo] = useState(whs.find((w) => w.id !== start)?.id || ''); const [n, setN] = useState(''); const [why, setWhy] = useState(''); const [busy, setBusy] = useState(false)
  const save = async () => { const v = parseFloat(n); if (!(v > 0)) return toast('Escribe la cantidad'); if (from === to) return toast('Elige dos bodegas distintas'); setBusy(true)
    try { await rpc('transfer_stock', { p_product: p.id, p_from: from, p_to: to, p_qty: v, p_reason: why.trim() || null }); toast(`Trasladadas ${v} und de ${p.name}`); onDone() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <Modal title={'Trasladar ' + p.name} onClose={onClose}><div className="fgrid">
    <Field label="Desde" id="tr-f"><select id="tr-f" value={from} onChange={(e) => setFrom(e.target.value)}>{whs.map((x) => <option key={x.id} value={x.id}>{whLabel(x)} ({qty(p.id, x.id)} und)</option>)}</select></Field>
    <Field label="Hacia" id="tr-t"><select id="tr-t" value={to} onChange={(e) => setTo(e.target.value)}>{whs.filter((x) => x.id !== from).map((x) => <option key={x.id} value={x.id}>{whLabel(x)} ({qty(p.id, x.id)} und)</option>)}</select></Field>
    <Field label="Cantidad" id="tr-q"><input id="tr-q" type="number" min={0} step="1" inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} /></Field>
    <Field label="Motivo (opcional)" id="tr-m"><input id="tr-m" maxLength={80} placeholder="Ej.: reposición de sala" value={why} onChange={(e) => setWhy(e.target.value)} /></Field></div>
    <p className="note">Sale de una bodega y entra a la otra; el total del producto no cambia. Queda en Movimientos con quién y cuándo.</p>
    <button className="btn big" onClick={save} disabled={busy || !to}>Trasladar</button></Modal>
}

function MovesModal({ onClose }: { onClose: () => void }) {
  const { data, error } = useLoad(async () => { const r = await sb.from('stock_moves').select('id,qty,reason,created_at,products(name),warehouses(name)').order('created_at', { ascending: false }).limit(150); if (r.error) throw new Error(r.error.message); return r.data as any[] }, [])
  return <Modal title="Movimientos de inventario" onClose={onClose} wide>{!data ? <Loading error={error} /> : <><p className="note">Últimos 150 movimientos: ventas, compras, devoluciones, ajustes y traslados.</p>
    <div className="scroll"><table><thead><tr><th>Fecha</th><th>Producto</th><th>Origen</th><th className="hide-s">Bodega</th><th className="r">Cant.</th></tr></thead><tbody>
      {data.map((m) => <tr key={m.id}><td className="sub">{fdate(m.created_at)}</td><td>{m.products?.name}</td><td className="sub">{m.reason}</td><td className="sub hide-s">{m.warehouses?.name}</td><td className="r" style={{ color: Number(m.qty) < 0 ? 'var(--red)' : 'var(--ok)' }}>{Number(m.qty) > 0 ? '+' : ''}{Number(m.qty)}</td></tr>)}
      {!data.length && <tr><td colSpan={5} className="empty">Sin movimientos todavía.</td></tr>}</tbody></table></div></>}</Modal>
}

/** Importación desde Excel: código; nombre; categoría; costo; precio detal; existencia. Acepta 1.234,56 y 1234.56. */
function PrintModal({ list, onClose }: { list: P[]; onClose: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast()
  const val = list.reduce((a, p) => a + (p.active ? Number(p.stock) * (p.cost || 0) : 0), 0)
  return <Modal title="Inventario para imprimir o guardar en PDF" onClose={onClose} wide>
    <p className="note" style={{ margin: 0 }}>Presiona <b>Imprimir</b> y en "Destino" elige <b>Guardar como PDF</b> para obtener el archivo.</p>
    <div className="inv-doc">
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>{co.logo_path && <img className="doc-logo" src={logoUrl(co.logo_path)} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />}<div><h2 style={{ margin: 0 }}>{co.name}</h2><div>{cfg().idShort} {idFmt(co.rif)}</div></div></div>
        <div style={{ textAlign: 'right' }}><b>INVENTARIO</b><br />{fdate(Date.now())} · {list.length} productos<br />Valor a costo: {usd(val)}</div></div>
      <table style={{ marginTop: 10 }}><thead><tr><th>Código</th><th>Producto</th><th>Categoría</th><th className="r">Exist.</th><th className="r">Costo $</th><th className="r">Detal $</th><th className="r">Total costo $</th></tr></thead><tbody>
        {list.map((p) => <tr key={p.id}><td>{p.code}</td><td>{p.name}{!p.active && ' (inactivo)'}</td><td>{p.category}</td><td className="r">{Number(p.stock)}</td><td className="r">{usd(p.cost || 0)}</td><td className="r">{usd(grossOf(p.prices.detal || 0, p.taxable, Number(co.iva)))}</td><td className="r">{usd(Number(p.stock) * (p.cost || 0))}</td></tr>)}</tbody></table>
    </div>
    <div className="tools"><button className="btn" onClick={() => { logExport('el inventario en PDF / impresión'); try { window.print() } catch { toast('La impresión no está disponible') } }}>Imprimir / Guardar PDF</button><button className="btn ghost" onClick={onClose}>Cerrar</button></div>
  </Modal>
}

function ImportModal({ all, wh, whName, multi, onClose, onDone }: { all: P[]; wh: string; whName?: string; multi: boolean; onClose: () => void; onDone: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast(); const [t, setT] = useState(''); const [busy, setBusy] = useState(false)
  // Chile: el punto separa miles (1.290 = 1290). Un Excel con punto decimal guarda "1.290" como 1.29 y "4.800" como 4.8:
  // como el peso no tiene centavos, un monto de 1 o 2 cifras con 1 o 2 decimales se lee como miles y se marca para revisar.
  const clMiles = (s: string) => isCL() && /^\d{1,2}\.\d{1,2}$/.test(String(s).replace(/[^\d.,-]/g, ''))
  const money = (s: string) => { let x = String(s).replace(/[^\d.,-]/g, ''); if (clMiles(x)) x = x.replace(/\.(\d+)$/, (_, d) => d.padEnd(3, '0'))
    if (isCL() && /\.\d{3}(\D|$)/.test(x)) x = x.replace(/\./g, ''); if (x.includes(',')) x = x.replace(/\./g, '').replace(',', '.'); const v = Math.round(parseFloat(x) * 100); return v > 0 ? v : 0 }
  const iva = Number(co.iva)
  /** Lee cada fila y calcula el % de ganancia (si trae precio) o el precio (si trae % y no precio). */
  const parse = (txt: string) => { const seen = new Set<string>()
    return txt.split('\n').map((l) => l.split(/[;\t]/).map((x) => x.trim())).filter((r) => r.length >= 4 && r[1]).map((r) => {
      const cost = money(r[3]), ex = all.find((p) => p.code === r[0]), pctIn = parseFloat(String(r[7] || '').replace('%', '').replace(',', '.'))
      const ivaCol = (r[6] || '').trim().toLowerCase(), taxable = ivaCol ? !/^(e|ex|exento|no|0|0%|n)$/.test(ivaCol) : undefined
      const tax = taxable ?? ex?.taxable ?? true
      let netDet = netOf(money(r[4]), tax, iva), fromPct = false   // Chile: la lista trae precios con IVA
      if (!netDet && cost > 0 && pctIn > -100) { netDet = Math.round(cost * (1 + pctIn / 100)); if (isCL()) netDet = netOf(Math.round(grossOf(netDet, tax, iva) / 100) * 100, tax, iva); fromPct = true }
      const why = !r[0] ? 'sin código' : seen.has(r[0]) ? 'código repetido' : !netDet ? 'sin precio ni %' : ''
      if (r[0]) seen.add(r[0])
      return { r, cost, ex, taxable, tax, netDet, fromPct, pct: markupOf(netDet, cost), why, guess: clMiles(r[3]) || clMiles(r[4]) }
    }) }
  const prev = parse(t)
  const run = async () => {
    let n = 0, u = 0, skip = 0; setBusy(true)
    for (const { r, cost, ex, taxable, netDet, why } of prev) {
      if (why) { skip++; continue }
      const stock = Math.max(0, parseFloat(r[5]) || 0)
      // sin permiso de precios (inventario): en los productos que ya existen solo se actualizan costo y existencia
      const pr = can(me, 'precios') ? { prices: { ...ex?.prices, detal: netDet }, ...(taxable !== undefined ? { taxable } : {}) } : {}
      if (ex) { const { error } = await sb.from('products').update({ ...pr, ...(cost ? { cost } : {}) }).eq('id', ex.id); if (error) { skip++; continue }
        if (stock !== Number(ex.stock)) await rpc('adjust_stock', { p_product: ex.id, p_mode: 'set', p_qty: stock, p_reason: 'Importación de lista', p_warehouse: wh || null }).catch(() => {}); u++ }
      else { const { data, error } = await sb.from('products').insert({ company_id: co.id, code: r[0], name: r[1], category: r[2] || 'General', cost, prices: { detal: netDet, mayor: Math.round(netDet * 0.88) }, taxable: taxable ?? true, stock: 0, min_stock: 5 }).select('id').single()
        if (error) { skip++; continue } if (stock > 0) await rpc('adjust_stock', { p_product: (data as any).id, p_mode: 'in', p_qty: stock, p_reason: 'Importación de lista', p_warehouse: wh || null }).catch(() => {}); n++ }
    }
    setBusy(false); if (!n && !u) return toast('No encontré filas válidas')
    toast(`${n} nuevos, ${u} actualizados${skip ? ', ' + skip + ' filas omitidas' : ''}`); onDone()
  }
  const fromFile = async (f?: File) => { if (!f) return
    try { const rows = (await readTable(f)).filter((r) => r.some((x) => x)); const body = rows.filter((r, i) => !(i === 0 && /c[oó]digo|nombre|producto/i.test(r.join(' '))))
      if (!body.length) return toast('El archivo no tiene filas'); setT(body.map((r) => r.slice(0, 8).map((x) => x.replace(/[;\n]/g, ' ')).join(';')).join('\n')); toast(`${body.length} filas leídas de ${f.name}. Revísalas y presiona Importar.`) }
    catch (e: any) { toast(e.message) } }
  // Montos sin separador de miles (Chile: pesos enteros) para que Excel no confunda 1.290 con 1,29.
  const plantilla = () => { const m = isCL() ? '0' : '0.00', blank = Array.from({ length: 300 }, () => Array(8).fill(''))
    downloadXlsx('Plantilla productos',
      ['Código', 'Nombre', 'Categoría', isCL() ? 'Costo neto $ (sin punto)' : 'Costo $', isCL() ? 'Precio detal $ con IVA (sin punto)' : 'Precio detal $', 'Existencia', 'IVA (vacío = gravado, o escribe exento)', '% ganancia (si dejas el precio vacío, se calcula con este %)'],
      (isCL() ? [['2001', 'Galletas surtidas', 'Abarrotes', 850, 1290, 24, '', ''], ['2002', 'Arroz grado 2 1 kg', 'Abarrotes', 900, '', 18, '', 30], ['2003', 'Fideos espirales', 'Abarrotes', 550, '', 30, 'exento', 45]]
        : [['2001', 'Galletas surtidas', 'Víveres', 0.8, 1.2, 24, '', ''], ['2002', 'Harina de maíz 1 kg', 'Víveres', 1.1, '', 18, 'exento', 30], ['2003', 'Arroz 1 kg', 'Víveres', 1.25, '', 20, '', 35]]).concat(blank),
      [10, 30, 16, 14, 18, 11, 22, 26], [undefined, undefined, undefined, m, m, '0', undefined, '0.0']).catch((e) => toast(e.message)) }
  return <Modal title="Importar lista de productos" onClose={onClose} wide>
    <div id="imp-aviso" role="note" style={{ border: '1.5px solid var(--warn, #b7791f)', borderRadius: 10, padding: '10px 12px', background: 'color-mix(in srgb, var(--warn, #b7791f) 9%, transparent)' }}>
      <b>Antes de importar, revisa los montos en tu Excel</b>
      {isCL() ? <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
        <li>Escribe los montos <b>sin punto</b>: <code>1290</code>, no <code>1.290</code>.</li>
        <li>O pon las celdas de costo y precio en formato <b>"Número sin decimales"</b>.</li>
        <li>Si tu Excel usa el punto como decimal, al escribir 1.290 guarda 1,29 y el precio queda mal.</li></ul>
        : <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
        <li>Escribe los montos <b>sin separador de miles</b>: <code>1250,50</code> o <code>1250.50</code>, no <code>1.250,50</code>.</li>
        <li>O pon las celdas de costo y precio en formato <b>"Número con 2 decimales"</b>.</li></ul>}
      <small className="sub">En la vista previa verás cada monto como lo leyó el sistema: confírmalo antes de presionar Importar.</small></div>
    <div className="panel" style={{ background: 'var(--zone)', border: 0, margin: 0 }}><b>Opción 1: adjuntar un archivo</b> (Excel .xlsx o CSV)
      <div className="tools" style={{ marginTop: 8 }}><label className="btn ghost" style={{ cursor: 'pointer' }}>Elegir archivo…<input type="file" accept=".xlsx,.csv,.txt,.tsv" hidden aria-label="Archivo de productos" onChange={(e) => { fromFile(e.target.files?.[0]); e.target.value = '' }} /></label>
        <button type="button" className="link" onClick={plantilla}>Descargar plantilla de Excel</button></div></div>
    <p style={{ margin: 0 }}><b>Opción 2: pegar</b> desde Excel estas columnas (separadas por punto y coma o tabulación):</p><p className="cred" style={{ margin: 0 }}><code>código; nombre; categoría; costo; precio detal; existencia; IVA (opcional: exento); % ganancia (opcional)</code></p>
    <div className="field"><label htmlFor="imp-t">Lista</label><textarea id="imp-t" rows={8} value={t} onChange={(e) => setT(e.target.value)} placeholder={isCL() ? '2001;Galletas surtidas;Víveres;850;1290;24\n2002;Jugo 1 L;Bebidas;1100;1590;18' : '2001;Galletas surtidas;Víveres;0,80;1,20;24\n2002;Jugo 1 L;Bebidas;1,10;1,60;18'} /></div>
    {prev.length > 0 && <ImportPreview rows={prev} iva={iva} />}
    {!can(me, 'precios') && <p className="note">En los productos que ya existen se actualizan el costo y la existencia; los precios de venta los cambia el administrador.</p>}
    {multi && <p className="note">La columna de existencia se carga en <b>{whName}</b>. Para cargar otra bodega, elígela arriba en Inventario antes de importar.</p>}
    <p className="note">Si la fila trae costo y precio, se muestra el % de ganancia que resulta. Si trae costo y % pero no precio, el precio detal se calcula solo. Si el código ya existe se actualizan costo, precio detal, existencia (queda en movimientos) y el IVA si viene la columna. Si la columna IVA está vacía, el producto queda gravado. Filas repetidas o sin precio se omiten.</p>
    <button className="btn big" onClick={run} disabled={busy || !t.trim()}>{busy ? 'Importando…' : 'Importar'}</button></Modal>
}

type Row = { r: string[]; cost: number; tax: boolean; netDet: number; fromPct: boolean; pct: number | null; why: string; ex?: P; guess: boolean }
function ImportPreview({ rows, iva }: { rows: Row[]; iva: number }) {
  const ok = rows.filter((x) => !x.why), withPct = ok.filter((x) => x.pct != null)
  const avg = withPct.length ? withPct.reduce((a, x) => a + (x.pct as number), 0) / withPct.length : null
  const tone = (p: number | null) => (p == null ? undefined : p < 0 ? 'var(--red)' : p < 10 ? 'var(--warn, #b7791f)' : 'var(--ok)')
  return <div className="field" id="imp-prev"><label>Vista previa: {ok.length} de {rows.length} filas se importarán{avg != null && <> · ganancia promedio <b>{pct1(avg)}%</b></>}</label>
    <div className="scroll" style={{ maxHeight: 260 }}><table><thead><tr><th>Código</th><th>Producto</th><th className="r">Costo</th><th className="r">Precio detal{isCL() ? ' (con IVA)' : ''}</th><th className="r">% ganancia</th><th className="r">Ganancia c/u</th></tr></thead><tbody>
      {rows.slice(0, 200).map((x, i) => <tr key={i} style={x.why ? { opacity: .55 } : undefined}><td className="sub">{x.r[0]}{x.ex && <><br /><small>actualiza</small></>}</td><td>{x.r[1]}</td><td className="r">{x.cost ? usd(x.cost) : '—'}{x.guess && <><br /><small style={{ color: 'var(--warn, #b7791f)' }}>revisar</small></>}</td>
        <td className="r">{x.netDet ? usd(grossOf(x.netDet, x.tax, iva)) : '—'}{x.fromPct && <><br /><small className="sub">calculado</small></>}</td>
        <td className="r" style={{ color: tone(x.pct), fontWeight: 600 }}>{x.why ? <small>{x.why}</small> : x.pct == null ? <small className="sub">falta costo</small> : pct1(x.pct) + '%'}</td>
        <td className="r">{!x.why && x.cost ? usd(x.netDet - x.cost) : '—'}</td></tr>)}</tbody></table></div>
    {rows.length > 200 && <small className="sub">Se muestran las primeras 200 filas.</small>}
    {rows.some((x) => x.guess) && <p className="note">Las filas marcadas con <b>revisar</b> traían montos como 1.29 o 4.8: se leyeron como $1.290 y $4.800 (en Excel el punto se tomó como decimal). Confirma que los precios estén bien antes de importar.</p>}
    {withPct.some((x) => (x.pct as number) < 0) && <p className="note" style={{ color: 'var(--red)' }}>Hay productos con el precio por debajo del costo (en rojo). Revísalos antes de importar.</p>}</div>
}
