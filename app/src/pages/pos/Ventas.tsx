import { useState, type ReactNode } from 'react'
import { sb } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { can } from '../../lib/menus'
import { usd, bs, fdate, ftime } from '../../lib/format'
import { pmName, catalog, useCatalog } from '../../lib/pos'
import { useLoad, Loading } from '../../ui/kit'
import Receipt from './Receipt'

const day = (d: Date) => d.toISOString().slice(0, 10)
const STATUS: Record<string, ReactNode> = { ok: <span className="badge ok">Pagada</span>, parcial: <span className="badge tag">Devolución parcial</span>, devuelta: <span className="badge red">Devuelta</span> }

async function load(from: string, to: string) {
  const a = new Date(from + 'T00:00').toISOString(), b = new Date(new Date(to + 'T00:00').getTime() + 864e5).toISOString()
  const [s, n, u, k] = await Promise.all([
    sb.from('sales').select('id,number,created_at,user_id,customer_id,total,discount,status,payments(method,method_id)').gte('created_at', a).lt('created_at', b).order('created_at', { ascending: false }).limit(1000),
    sb.from('credit_notes').select('sale_id,total').gte('created_at', a).lt('created_at', b),
    sb.from('profiles').select('id,name'),
    sb.from('customers').select('id,name'),
  ])
  for (const r of [s, n, u, k]) if (r.error) throw new Error(r.error.message)
  return { sales: s.data as any[], credits: n.data as any[], users: u.data as any[], customers: k.data as any[] }
}

export default function Ventas() {
  useCatalog()
  const { me } = useSession(); const co = me!.company!; const admin = can(me, 'supervisa')
  const today = day(new Date()); const [from, setFrom] = useState(today); const [to, setTo] = useState(today)
  const [q, setQ] = useState(''); const [vu, setVu] = useState(''); const [vm, setVm] = useState(''); const [doc, setDoc] = useState<string | null>(null)
  const { data, error, reload } = useLoad(() => load(from, to), [from, to])
  const range = (k: string) => { const d = new Date(); setTo(day(d)); if (k === 'hoy') setFrom(day(d)); else { d.setDate(d.getDate() - (k === '7' ? 6 : 29)); setFrom(day(d)) } }
  const isR = (k: string) => { const d = new Date(); if (k === 'hoy') return from === today && to === today; d.setDate(d.getDate() - (k === '7' ? 6 : 29)); return from === day(d) && to === today }
  if (!data) return <Loading error={error} />
  const uname = (id: string) => data.users.find((u) => u.id === id)?.name || (id === me!.id ? me!.name : '—')
  const cname = (id: string | null) => (id && data.customers.find((k) => k.id === id)?.name) || 'Cliente general'
  let l = data.sales; if (!admin) l = l.filter((s) => s.user_id === me!.id); else { if (vu) l = l.filter((s) => s.user_id === vu); if (vm) l = l.filter((s) => s.payments.some((p: any) => pmName(p.method_id, p.method) === vm)) }
  const ql = q.toLowerCase().trim(); if (ql) l = l.filter((s) => (s.number + ' ' + cname(s.customer_id)).toLowerCase().includes(ql))
  const ids = new Set(l.map((s) => s.id)); const nc = data.credits.filter((n) => ids.has(n.sale_id)).reduce((a, n) => a + Number(n.total), 0)
  const tot = l.reduce((a, s) => a + Number(s.total), 0) - nc, desc = l.reduce((a, s) => a + Number(s.discount), 0)
  return <>
    <div className="kpis"><div className="kpi hi"><small>Total vendido (neto)</small><span className="num">{usd(tot)}</span><em>{bs(tot, co.rate)}</em></div>
      <div className="kpi"><small>Documentos</small><span className="num">{l.length}</span><em>{nc ? 'devoluciones ' + usd(nc) : 'sin devoluciones'}</em></div>
      <div className="kpi"><small>Ticket promedio</small><span className="num">{usd(l.length ? Math.round(tot / l.length) : 0)}</span><em>{desc ? 'descuentos ' + usd(desc) : 'por venta'}</em></div></div>
    <div className="tools"><input className="search" placeholder="Buscar por número o cliente…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar venta" />
      <div className="chips">{[['hoy', 'Hoy'], ['7', '7 días'], ['30', '30 días']].map(([k, n]) => <button key={k} className={'chip' + (isR(k) ? ' on' : '')} onClick={() => range(k)}>{n}</button>)}</div></div>
    <div className="tools">
      <div className="field"><label htmlFor="vfrom">Desde</label><input className="inp" type="date" id="vfrom" value={from} onChange={(e) => { if (e.target.value) { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value) } }} /></div>
      <div className="field"><label htmlFor="vto">Hasta</label><input className="inp" type="date" id="vto" value={to} onChange={(e) => { if (e.target.value) { setTo(e.target.value); if (e.target.value < from) setFrom(e.target.value) } }} /></div>
      {admin && <><div className="field"><label htmlFor="vu">Vendedor</label><select className="inp" id="vu" value={vu} onChange={(e) => setVu(e.target.value)}><option value="">Todos</option>{data.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
        <div className="field"><label htmlFor="vm">Método de pago</label><select className="inp" id="vm" value={vm} onChange={(e) => setVm(e.target.value)}><option value="">Todos</option>{catalog().map((m) => <option key={m.id} value={m.name}>{m.name}{m.active ? '' : ' (inactivo)'}</option>)}</select></div></>}
    </div>
    <div className="scroll"><table><thead><tr><th>Número</th><th>Fecha</th><th>Cliente</th><th className="hide-s">Vendedor</th><th className="hide-s">Pago</th><th className="r">Total</th><th>Estado</th></tr></thead><tbody>
      {l.slice(0, 300).map((s) => <tr key={s.id} className="click" onClick={() => setDoc(s.id)}><td><b>{s.number}</b></td><td className="sub">{fdate(s.created_at)} {ftime(s.created_at)}</td><td>{cname(s.customer_id)}</td>
        <td className="hide-s sub">{uname(s.user_id)}</td><td className="hide-s sub">{[...new Set(s.payments.map((p: any) => pmName(p.method_id, p.method)))].join(' + ')}</td><td className="r"><b>{usd(Number(s.total))}</b></td><td>{STATUS[s.status]}</td></tr>)}
      {!l.length && <tr><td colSpan={7} className="empty">No hay ventas con estos filtros.</td></tr>}</tbody></table></div>
    {doc && <Receipt saleId={doc} onClose={() => { setDoc(null); reload() }} />}
  </>
}
