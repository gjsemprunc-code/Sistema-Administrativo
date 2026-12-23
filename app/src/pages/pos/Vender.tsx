import { useEffect, useMemo, useRef, useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { can } from '../../lib/menus'
import { usd, bs, ftime, fdate } from '../../lib/format'
import { productImgUrl } from '../../lib/logo'
import { isCL, cfg, grossOf, docWarning, idFmt } from '../../lib/country'
import { type Product, type Customer, type Line, priceOf, lineNet, cartCalc, combDisc, addPay, igtfPct, type Pay } from '../../lib/pos'
import { isNetErr, saveCache, loadCache, enqueue, useSync, type Pending } from '../../lib/offline'
import OfflineReceipt from './OfflineReceipt'
import { useToast, Loading, Modal, Field } from '../../ui/kit'
import PayModal from './Pay'
import Receipt from './Receipt'
import FiscalFields, { emptyFiscal, fiscalRow } from '../../ui/FiscalFields'

type Held = { id: string; payload: { lines: Line[]; customer: string | null; list: string; sd: number }; created_at: string }

async function load(uid: string) {
  const [p, k, s, h, loc] = await Promise.all([
    sb.from('products').select('id,code,barcode,name,category,prices,taxable,stock,min_stock,image_path,active').eq('active', true).order('name'),
    sb.from('customers').select('id,name,doc,phone,price_list,credit_limit,address,comuna,city,email,giro').order('name'),
    sb.from('shifts').select('id,opened_at').eq('user_id', uid).eq('status', 'abierto').maybeSingle(),
    sb.from('held_sales').select('id,payload,created_at').eq('user_id', uid).order('created_at'),
    rpc<Loc>('my_location').catch(() => null),
  ])
  for (const r of [p, k, s, h]) if (r.error) throw new Error(r.error.message)
  // existencia de la bodega de la sucursal del usuario (no el total del comercio)
  let prods = p.data as Product[]
  if (loc?.warehouse_id) {
    const st = await sb.from('product_stock').select('product_id,qty').eq('warehouse_id', loc.warehouse_id)
    if (st.error) throw new Error(st.error.message)
    const q = new Map((st.data as { product_id: string; qty: number }[]).map((x) => [x.product_id, Number(x.qty)]))
    prods = prods.map((x) => ({ ...x, stock: q.get(x.id) ?? 0 }))
  }
  return { loc, products: prods, customers: k.data as Customer[], shift: s.data as { id: string } | null, held: h.data as Held[] }
}

type Loc = { branch_id: string; branch: string; warehouse_id: string; warehouse: string; branches: number }

export default function Vender() {
  const { me, refresh } = useSession(); const co = me!.company!; const toast = useToast(); const admin = can(me, 'supervisa')
  const [data, setData] = useState<Awaited<ReturnType<typeof load>> | null>(null); const [err, setErr] = useState('')
  const reload = () => (!navigator.onLine && loadCache(me!.id, 'pos') ? Promise.reject(new Error('Failed to fetch')) : load(me!.id)).then((d) => { saveCache(me!.id, 'pos', d); setData(d) }).catch((e) => { const c = isNetErr(e) && loadCache<Awaited<ReturnType<typeof load>>>(me!.id, 'pos'); if (c) setData(c.data); else setErr(e.message) })
  const sync = useSync(); const offline = !sync.online; const [pend, setPend] = useState<Pending | null>(null)
  const needNet = (what: string) => { toast(what + ' requiere conexión a internet'); return true }
  useEffect(() => { reload() }, []) // eslint-disable-line
  const [lines, setLines] = useState<Line[]>([]); const [cust, setCust] = useState<string | null>(null); const [list, setList] = useState('detal'); const [sd, setSd] = useState(0); const [dm, setDm] = useState<'pct' | 'monto' | 'total'>('pct'); const [dv, setDv] = useState(0)
  const [q, setQ] = useState(''); const [cat, setCat] = useState('todos'); const [cq, setCq] = useState(''); const [paying, setPaying] = useState(false); const [doc, setDoc] = useState<string | null>(null)
  const [newCust, setNewCust] = useState<string | null>(null); const [bal, setBal] = useState(0); const qRef = useRef<HTMLInputElement>(null)
  const prods = useMemo(() => new Map((data?.products || []).map((p) => [p.id, p])), [data])
  const customer = data?.customers.find((k) => k.id === cust) || null
  const [due, setDue] = useState<{ overdue: number; oldest_due: string | null }>({ overdue: 0, oldest_due: null })
  useEffect(() => { if (cust) { rpc<number>('customer_balance', { p_customer: cust }).then((b) => setBal(Number(b))).catch(() => setBal(0)); rpc<any>('customer_aging', { p_customer: cust }).then((a) => setDue({ overdue: Number(a.overdue), oldest_due: a.oldest_due })).catch(() => setDue({ overdue: 0, oldest_due: null })) } else { setBal(0); setDue({ overdue: 0, oldest_due: null }) } }, [cust])

  if (!data) return <Loading error={err} />
  if (!data.shift) return <OpenShift onDone={reload} />
  if (!co.rate) return <div className="pstat due">El comercio no tiene tasa configurada. {admin ? 'Actualízala con el botón amarillo de arriba.' : 'Pide al administrador que la configure.'}</div>

  const cats = [...new Set(data.products.map((p) => p.category))]
  const ql = q.toLowerCase().trim()
  const shown = data.products.filter((p) => (cat === 'todos' || p.category === cat) && (!ql || `${p.name} ${p.code} ${p.barcode || ''}`.toLowerCase().includes(ql)))
  const inCart = (id: string) => lines.find((l) => l.product_id === id)?.qty || 0
  // descuento a toda la venta: en %, por monto (sobre el total con IVA) o "total final"; el monto se convierte en el % exacto
  const base = cartCalc(lines, prods, list, 0, co.iva)
  const sde = dm === 'pct' ? sd : (() => { const a = dm === 'monto' ? Math.round(dv * 100) : base.total - Math.round(dv * 100); return base.total > 0 && a > 0 ? Math.min(100, Math.round(a / base.total * 1e8) / 1e6) : 0 })()
  const c = cartCalc(lines, prods, list, sde, co.iva); const n = lines.reduce((a, l) => a + l.qty, 0)
  const cap = me!.role === 'admin' ? null : (co.discount_caps?.[me!.role] ?? co.discount_caps?.empleado ?? { pct: Number(co.max_discount), amt: null })
  const capTxt = cap ? `${String(Number(cap.pct)).replace('.', ',')}%${cap.amt != null ? ' y ' + usd(cap.amt) + ' por venta' : ''}` : ''
  const dline = Math.max(0, ...lines.map((l) => combDisc(l.discount, sde)))
  const dover = !!cap && c.desc > 0 && (dline > Number(cap.pct) + 1e-9 || (cap.amt != null && c.desc > cap.amt))

  const add = (p: Product) => {
    if (inCart(p.id) >= Number(p.stock)) return toast('No hay más existencia de ' + p.name)
    setLines((ls) => ls.some((l) => l.product_id === p.id) ? ls.map((l) => l.product_id === p.id ? { ...l, qty: l.qty + 1 } : l) : [...ls, { product_id: p.id, qty: 1, discount: 0 }])
  }
  const setQty = (id: string, v: number) => {
    const p = prods.get(id)!; if (!(v > 0)) v = 1
    if (v > Number(p.stock)) { v = Number(p.stock); toast(`Solo hay ${p.stock} disponibles de ${p.name}`) }
    setLines((ls) => ls.map((l) => l.product_id === id ? { ...l, qty: v } : l))
  }
  const dec = (id: string) => setLines((ls) => ls.flatMap((l) => l.product_id !== id ? [l] : l.qty > 1 ? [{ ...l, qty: l.qty - 1 }] : []))
  const discOk = (a: number, b: number) => { if (a < 0 || b < 0 || a > 100 || b > 100) { toast('El descuento debe estar entre 0 y 100%'); return false } return true }
  const scan = () => {
    const v = q.trim(); if (!v) return
    const hit = data.products.find((p) => p.code === v || p.barcode === v) || (shown.length === 1 ? shown[0] : null)
    if (!hit) { qRef.current?.select(); return toast(shown.length ? 'Hay varios productos; tócalo en la lista' : 'No encontré el código ' + v) }
    add(hit); setQ(''); qRef.current?.focus()
  }
  const pick = (k: Customer) => { setCust(k.id); setList(k.price_list || 'detal'); setCq('') }
  const clear = () => { setLines([]); setCust(null); setList('detal'); setSd(0); setDm('pct'); setDv(0) }
  const hold = async () => { if (offline && needNet('Poner en espera')) return
    const { error } = await sb.from('held_sales').insert({ company_id: co.id, payload: { lines, customer: cust, list, sd: sde } })
    if (error) return toast(error.message); clear(); reload(); toast('Venta puesta en espera')
  }
  const resume = async (h: Held) => { if (offline && needNet('Retomar una venta en espera')) return
    if (lines.length) await sb.from('held_sales').insert({ company_id: co.id, payload: { lines, customer: cust, list, sd: sde } })
    await sb.from('held_sales').delete().eq('id', h.id)
    setLines(h.payload.lines.filter((l) => prods.has(l.product_id)).map((l) => ({ ...l, qty: Math.min(l.qty, Number(prods.get(l.product_id)!.stock)) })).filter((l) => l.qty > 0))
    setCust(h.payload.customer); setList(h.payload.list); setSd(h.payload.sd); setDm('pct'); setDv(0); reload(); toast('Venta retomada')
  }
  const cmatch = cq.trim() ? data.customers.filter((k) => { const t = cq.toLowerCase(), d = t.replace(/\W/g, ''); return k.name.toLowerCase().includes(t) || (!!d && (k.doc || '').replace(/\W/g, '').toLowerCase().includes(d)) }).slice(0, 6) : []

  return <div className="sell">
    <div>
      {data.loc && data.loc.branches > 1 && <p className="note" style={{ margin: '0 0 8px' }}>Vendes en <b>{data.loc.branch}</b> · la existencia es la de {data.loc.warehouse}</p>}
      <div className="tools"><input ref={qRef} className="search" placeholder="Escanea o escribe el código o nombre y presiona Enter…" value={q} autoComplete="off" aria-label="Buscar producto"
        onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); scan() } }} /></div>
      <div className="chips" style={{ marginBottom: 12 }}>{['todos', ...cats].map((x) => <button key={x} className={'chip' + (cat === x ? ' on' : '')} onClick={() => setCat(x)}>{x === 'todos' ? 'Todos' : x}</button>)}</div>
      <div className="grid">{shown.map((p) => { const left = Number(p.stock) - inCart(p.id), pr = priceOf(p, list)
        return <button key={p.id} className={'tile' + (Number(p.stock) <= Number(p.min_stock) ? ' low' : '')} disabled={left <= 0} onClick={() => add(p)}>
          {p.image_path && <img className="thumb" src={productImgUrl(p.image_path)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none' }} />}<span className="n">{p.name}</span><span className="p">{usd(grossOf(pr, p.taxable, Number(co.iva)))}</span><span className="s">{isCL() ? (p.taxable && Number(co.iva) > 0 ? 'IVA incluido' : 'Exento') : <>{bs(pr, co.rate)}{p.taxable && Number(co.iva) > 0 ? ' + IVA' : ''}</>}</span><span className="s">{left <= 0 ? 'Agotado' : `${left} disp. · ${p.code}`}</span></button> })}
        {!shown.length && <p className="empty">{data.products.length ? 'No hay productos que coincidan.' : 'Aún no hay productos. El administrador los agrega en Inventario.'}</p>}</div>
    </div>
    <aside className="cart" aria-label="Venta actual">
      <div className="mh"><h3 style={{ margin: 0 }}>Venta actual</h3><span>{n > 0 && <><button className="link" onClick={hold}>En espera</button> · <button className="link" onClick={clear}>Vaciar</button></>}</span></div>
      {data.held.length > 0 && <div className="chips" style={{ flexWrap: 'wrap' }}>{data.held.map((h) => <button key={h.id} className="chip" onClick={() => resume(h)}>En espera: {data.customers.find((k) => k.id === h.payload.customer)?.name || 'venta'} · {ftime(h.created_at)}</button>)}</div>}
      {customer ? <div className="cred" style={{ padding: '10px 12px' }}><div className="mh"><b>{customer.name}</b><button className="x" style={{ width: 28, height: 28, fontSize: 15 }} onClick={() => { setCust(null); setList('detal') }} aria-label="Quitar cliente">×</button></div>
        <span className="sub">{idFmt(customer.doc) || 'Sin ' + cfg().idShort} · lista {co.price_lists.find((l) => l.key === customer.price_list)?.name || 'Detal'}</span>
        {(bal > 0 || customer.credit_limit > 0) && <><br /><span className="sub">Debe {usd(Math.max(0, bal))}{customer.credit_limit > 0 && ` · límite ${usd(customer.credit_limit)} · disponible ${usd(Math.max(0, customer.credit_limit - bal))}`}</span></>}
        {due.overdue > 0 && <><br /><span className="badge red">Deuda vencida {usd(due.overdue)} desde {fdate(due.oldest_due + 'T12:00')}</span></>}</div>
        : <div className="field"><label htmlFor="pcq" style={{ display: 'flex', justifyContent: 'space-between' }}>Cliente <button type="button" className="link" style={{ padding: 0, fontSize: 12.5 }} onClick={() => offline ? needNet('Crear clientes') : setNewCust('')}>+ Nuevo cliente</button></label>
          <input id="pcq" placeholder={cfg().idLabel + ' o nombre (opcional)'} autoComplete="off" value={cq} onChange={(e) => setCq(e.target.value)} />
          {cq.trim() && <div className="blist" style={{ marginTop: 6 }}>{cmatch.map((k) => <button key={k.id} className="btn ghost sm" style={{ justifyContent: 'flex-start', textAlign: 'left' }} onClick={() => pick(k)}>{k.name} · {k.doc || 'sin ' + cfg().idShort}</button>)}
            {!cmatch.length && cq.trim().length >= 3 && <button className="btn ghost sm" onClick={() => offline ? needNet('Crear clientes') : setNewCust(cq.trim())}>Crear cliente «{cq.trim()}»</button>}</div>}</div>}
      <div className="field"><label htmlFor="plist">Lista de precios</label><select id="plist" value={list} disabled={!admin} title={admin ? '' : 'La lista la define el cliente; solo el administrador puede cambiarla'} onChange={(e) => setList(e.target.value)}>{co.price_lists.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></div>
      <ul>{lines.map((l) => { const p = prods.get(l.product_id)!; const lp = priceOf(p, list), net = lineNet(p, list, l.discount, sde)
        return <li key={l.product_id}><b style={{ fontSize: 14 }}>{p.name}</b>
          <span className="qty"><button onClick={() => dec(p.id)} aria-label="Menos">−</button>
            <input className="inp" style={{ width: 58, minHeight: 34, textAlign: 'center', padding: '0 4px' }} type="number" min={1} max={Number(p.stock)} inputMode="numeric" aria-label={'Cantidad de ' + p.name} defaultValue={l.qty} key={l.qty} onBlur={(e) => setQty(p.id, parseInt(e.target.value))} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
            <button onClick={() => add(p)} aria-label="Más">+</button></span>
          <span className="sub">{net < lp && <s>{usd(grossOf(lp, p.taxable, Number(co.iva)))}</s>} {usd(grossOf(net, p.taxable, Number(co.iva)))} × {l.qty} = <b>{usd(grossOf(net * l.qty, p.taxable, Number(co.iva)))}</b>{Number(co.iva) > 0 ? (p.taxable ? (isCL() ? ' · IVA incl.' : ` · IVA ${co.iva}%`) : ' · exento') : ''} · <label>desc. <input className="inp" style={{ width: 52, minHeight: 28, fontSize: 13, padding: '0 4px', textAlign: 'right' }} type="number" min={0} max={100} step={0.5} aria-label={'Descuento % de ' + p.name}
            defaultValue={l.discount || ''} key={'d' + l.discount} placeholder="0" onBlur={(e) => { const v = parseFloat(e.target.value) || 0; if (discOk(v, sde)) setLines((ls) => ls.map((x) => x.product_id === p.id ? { ...x, discount: v } : x)); else e.target.value = String(l.discount || '') }} />%</label></span></li> })}
        {!lines.length && <li className="empty" style={{ display: 'block', border: 0 }}>Escanea o toca un producto para agregarlo.</li>}</ul>
      {n > 0 && <div className="mh" style={{ flexWrap: 'wrap', gap: 6 }}><span className="sub">Descuento a toda la venta{cap ? ` (tu tope: ${capTxt})` : ''}</span>
        <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>{([['pct', '%'], ['monto', 'Monto'], ['total', 'Total final']] as const).map(([k, l]) => <button key={k} className={'chip' + (dm === k ? ' on' : '')} style={{ minHeight: 30, padding: '0 10px' }} onClick={() => { setDm(k); setSd(0); setDv(0) }}>{l}</button>)}
          {dm === 'pct' ? <><input className="inp" id="sdisc" style={{ width: 70, minHeight: 34, textAlign: 'right' }} type="number" min={0} max={100} step={0.5} placeholder="0" defaultValue={sd || ''} key={'s' + sd}
            onBlur={(e) => { const v = parseFloat(e.target.value) || 0; if (lines.every((l) => discOk(l.discount, v))) setSd(v); else e.target.value = String(sd || '') }} /> %</>
          : <input className="inp" id="sdisc" style={{ width: 100, minHeight: 34, textAlign: 'right' }} type="number" min={0} step={isCL() ? 1 : 0.01} inputMode="decimal" placeholder={dm === 'total' ? (base.total / 100).toFixed(isCL() ? 0 : 2) : '0'} defaultValue={dv || ''} key={dm + dv}
            onBlur={(e) => { const v = parseFloat(e.target.value) || 0; if (v < 0 || Math.round(v * 100) > base.total) { toast(dm === 'monto' ? 'El descuento no puede superar el total' : 'El total final no puede ser mayor que el total sin descuento'); e.target.value = String(dv || ''); return } setDv(v) }} />}</span></div>}
      <div className="sums"><span className="sub">{isCL() ? 'Neto' : 'Subtotal'}</span><span className="r">{usd(c.gross)}</span>{c.desc > 0 && <><span className="sub">Descuento</span><span className="r" style={{ color: 'var(--red)' }}>−{usd(c.desc)}</span></>}{(Number(co.iva) > 0 || c.iva > 0) && <><span className="sub">IVA</span><span className="r">{usd(c.iva)}</span></>}<span className="t">{usd(c.total)}</span><span className="r sub" style={{ alignSelf: 'end' }}>{bs(c.total, co.rate)}</span></div>
      {dover && <p className="pstat due" id="dover">El descuento supera tu tope ({capTxt}): al cobrar, un supervisor o administrador debe autorizar.{offline ? ' Sin conexión no se puede autorizar.' : ''}</p>}
      <button className="btn big" disabled={!n} onClick={() => setPaying(true)}>Cobrar</button>
    </aside>
    {paying && <PayModal total={c.total} customer={customer} balance={bal} overdue={due.overdue} offline={offline} discAuth={dover ? capTxt : ''} onClose={() => setPaying(false)}
      onPaid={async (payments, changeCur, docType, auth) => {
        const payload = { client_ref: crypto.randomUUID(), customer_id: cust, price_list: list, sale_discount: sde, rate: co.rate, created_at: new Date().toISOString(), change_currency: changeCur, doc_type: docType, items: lines, payments }
        if (!offline) {
          try { const r = await rpc('register_sale', { p: { ...payload, ...auth } }); setPaying(false); clear(); reload()   // la autorización no se guarda en el equipo
            if (r.fiscal_id) await rpc('fiscal_send', { p_doc: r.fiscal_id }).catch(() => {})   // emite el documento fiscal (si falla, queda pendiente y se reintenta solo)
            if (co.show_receipt === false) toast('Venta ' + r.number + ' registrada', { label: 'Ver comprobante', onClick: () => setDoc(r.id) }); else { setDoc(r.id); toast('Venta ' + r.number + ' registrada') } return }
          catch (e) { if (!isNetErr(e)) { if (/tasa/i.test((e as Error).message)) { await refresh(); throw new Error('La tasa del día cambió y ya se actualizó. Revisa los montos y vuelve a cobrar.') } throw e } }
        }
        if (payments.some((x) => x.method === 'credito')) throw new Error('Las ventas a crédito requieren conexión a internet')
        if (dover) throw new Error('Un descuento sobre tu tope necesita conexión a internet para autorizarlo')
        // sin conexión: guardar en el equipo y mostrar comprobante provisional
        let pays: Pay[] = []; payments.forEach((x) => { pays = [...pays, addPay(pays, c.total, x.method, x.amount_native, co.rate, igtfPct(co), x.reference)] })
        const p: Pending = { client_ref: payload.client_ref, payload, created_at: payload.created_at, preview: { customer: customer?.name || null, rate: co.rate, changeCur,
          items: lines.map((l) => { const pr = prods.get(l.product_id)!; return { name: pr.name, qty: l.qty, price: lineNet(pr, list, l.discount, sde), taxable: pr.taxable } }),
          sub: c.sub, iva: c.iva, total: c.total, desc: c.desc, igtf: pays.reduce((a, x) => a + x.igtf, 0), change: pays.reduce((a, x) => a + x.base, 0) - c.total, pays: payments } }
        enqueue(p)
        const next = data && { ...data, products: data.products.map((pr) => { const l = lines.find((x) => x.product_id === pr.id); return l ? { ...pr, stock: Number(pr.stock) - l.qty } : pr }) }
        if (next) { setData(next); saveCache(me!.id, 'pos', next) }
        setPaying(false); clear()
        if (co.show_receipt === false) toast('Sin conexión: venta guardada en el equipo', { label: 'Ver comprobante', onClick: () => setPend(p) }); else { setPend(p); toast('Sin conexión: venta guardada en el equipo. Se sincroniza al volver internet.') }
      }} />}
    {pend && <OfflineReceipt p={pend} onClose={() => setPend(null)} />}
    {doc && <Receipt saleId={doc} onClose={() => setDoc(null)} />}
    {newCust !== null && <NewCustomer doc={newCust} onClose={() => setNewCust(null)} onDone={(k) => { setNewCust(null); setData((d) => d && { ...d, customers: [...d.customers, k] }); pick(k) }} />}
  </div>
}

export function OpenShift({ onDone }: { onDone: () => void }) {
  const toast = useToast(); const [u, setU] = useState(isCL() ? '20000' : '20'); const [v, setV] = useState(isCL() ? '0' : '500'); const [busy, setBusy] = useState(false)
  const open = async () => { setBusy(true); try { await rpc('open_shift', { p_fund_usd: parseFloat(u) || 0, p_fund_ves: parseFloat(v) || 0 }); toast('Turno abierto'); onDone() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <div className="panel" style={{ maxWidth: 520 }}><h3>Abre tu turno para empezar a vender</h3><p className="note">Cuenta el fondo de caja con el que empiezas. Al cerrar, el sistema te dirá cuánto debería haber en cada método de pago.</p>
    <div className="fgrid" style={{ marginTop: 10 }}><Field label={isCL() ? 'Fondo de caja (pesos)' : 'Fondo en dólares'} id="sf-u"><input id="sf-u" type="number" min={0} step={isCL() ? 1 : 0.01} inputMode={isCL() ? 'numeric' : 'decimal'} value={u} onChange={(e) => setU(e.target.value)} /></Field>
      {!isCL() && <Field label="Fondo en bolívares" id="sf-v"><input id="sf-v" type="number" min={0} step="0.01" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></Field>}</div>
    <button className="btn big" style={{ marginTop: 12 }} onClick={open} disabled={busy}>Abrir turno</button></div>
}

function NewCustomer({ doc, onClose, onDone }: { doc: string; onClose: () => void; onDone: (k: Customer) => void }) {
  const { me } = useSession(); const looksDoc = /\d{5,}/.test(doc)
  const [f, setF] = useState({ name: looksDoc ? '' : doc, doc: looksDoc ? doc : '', phone: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [fx, setFx] = useState(emptyFiscal())
  const save = async () => {
    if (!f.name.trim()) return setErr('Escribe el nombre'); if (docWarning(f.doc)) return setErr(docWarning(f.doc)); setBusy(true)
    const { data, error } = await sb.from('customers').insert({ company_id: me!.company!.id, name: f.name.trim(), doc: idFmt(f.doc.trim()) || null, phone: f.phone.trim() || null, ...fiscalRow(fx) }).select('id,name,doc,phone,price_list,credit_limit,address,comuna,city,email,giro').single()
    setBusy(false); if (error) return setErr(/duplicate|unique/i.test(error.message) ? 'Ya existe un cliente con ese ' + cfg().idLabel : error.message)
    onDone(data as Customer)
  }
  return <Modal title="Nuevo cliente" onClose={onClose}><div className="fgrid">
    <Field label="Nombre o razón social" id="nk-n"><input id="nk-n" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <Field label={cfg().idLabel} id="nk-d"><input id="nk-d" maxLength={20} placeholder={cfg().idPlaceholder} value={f.doc} onChange={(e) => setF({ ...f, doc: e.target.value })} />{docWarning(f.doc) && <span className="note" style={{ color: 'var(--red)' }}>{docWarning(f.doc)}</span>}</Field>
    <Field label="Teléfono" id="nk-p"><input id="nk-p" type="tel" maxLength={20} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
    <FiscalFields f={fx} set={setFx} prefix="vk" /></div>
    {err && <p className="note" style={{ color: 'var(--red)' }} role="alert">{err}</p>}
    <button className="btn big" onClick={save} disabled={busy}>Guardar y usar en esta venta</button></Modal>
}
