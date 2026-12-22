import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { can } from '../../lib/menus'
import { usd, bs, fdate } from '../../lib/format'
import { curWord, payMethods, pmKey, pmName, useCatalog } from '../../lib/pos'
import { cfg, docWarning, idFmt, isCL } from '../../lib/country'
import { useLoad, Loading, Modal, Field, useToast } from '../../ui/kit'
import FiscalFields, { emptyFiscal, fiscalRow } from '../../ui/FiscalFields'

type K = { id: string; name: string; doc: string | null; phone: string | null; price_list: string; credit_limit: number; address?: string | null; comuna?: string | null; city?: string | null; email?: string | null; giro?: string | null }

async function load(admin: boolean) {
  const k = await sb.from('customers').select('id,name,doc,phone,price_list,credit_limit,address,comuna,city,email,giro').order('name')
  if (k.error) throw new Error(k.error.message)
  let bal = new Map<string, number>()
  if (admin) { const b = await rpc<{ customer_id: string; balance: number }[]>('customer_balances'); bal = new Map(b.map((x) => [x.customer_id, Number(x.balance)])) }
  return { customers: k.data as K[], bal }
}

export default function Clientes() {
  const { me } = useSession(); const co = me!.company!; const admin = can(me, 'supervisa')
  const { data, error, reload } = useLoad(() => load(admin), [])
  const [q, setQ] = useState(''); const [open, setOpen] = useState<K | null>(null); const [edit, setEdit] = useState<K | 'new' | null>(null)
  if (!data) return <Loading error={error} />
  const ql = q.toLowerCase().trim(), qd = ql.replace(/\W/g, '')
  const list = data.customers.filter((k) => !ql || k.name.toLowerCase().includes(ql) || (!!qd && (k.doc || '').replace(/\W/g, '').toLowerCase().includes(qd)))
  const recv = [...data.bal.values()].reduce((a, b) => a + Math.max(0, b), 0)
  const listName = (key: string) => co.price_lists.find((l) => l.key === key)?.name || 'Detal'
  return <>
    {admin && <div className="kpis"><div className="kpi hi"><small>Por cobrar (crédito)</small><span className="num">{usd(recv)}</span><em>{bs(recv, co.rate)}</em></div>
      <div className="kpi"><small>Clientes registrados</small><span className="num">{data.customers.length}</span><em>{[...data.bal.values()].filter((b) => b > 0).length} con saldo</em></div>
      <div className="kpi"><small>Pasaron su límite</small><span className="num">{data.customers.filter((k) => k.credit_limit > 0 && (data.bal.get(k.id) || 0) > k.credit_limit).length}</span><em>revisa antes de fiarles</em></div></div>}
    <div className="tools"><input className="search" placeholder={'Buscar por nombre o ' + cfg().idLabel + '…'} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar cliente" /><button className="btn" onClick={() => setEdit('new')}>+ Cliente</button></div>
    <div className="scroll"><table><thead><tr><th>Cliente</th><th>{cfg().idLabel}</th><th className="hide-s">Teléfono</th>{admin && <><th>Lista</th><th className="r">Límite</th><th className="r">Saldo</th></>}</tr></thead><tbody>
      {list.map((k) => { const b = data.bal.get(k.id) || 0
        return <tr key={k.id} className="click" onClick={() => setOpen(k)}><td><b>{k.name}</b></td><td className="sub">{idFmt(k.doc) || '—'}</td><td className="hide-s sub">{k.phone || '—'}</td>
          {admin && <><td>{listName(k.price_list)}</td><td className="r sub">{k.credit_limit ? usd(k.credit_limit) : 'sin límite'}</td>
            <td className="r">{b > 0 ? <><b style={{ color: 'var(--red)' }}>{usd(b)}</b>{k.credit_limit > 0 && b > k.credit_limit && <><br /><span className="badge red">Pasó su límite</span></>}</> : <span className="badge ok">Al día</span>}</td></>}</tr> })}
      {!list.length && <tr><td colSpan={6} className="empty">{data.customers.length ? 'No hay clientes que coincidan.' : 'Aún no hay clientes.'}</td></tr>}</tbody></table></div>
    {open && <CustomerView k={open} onClose={() => setOpen(null)} onEdit={() => { setEdit(open); setOpen(null) }} onChange={reload} />}
    {edit && <CustomerModal k={edit === 'new' ? null : edit} all={data.customers} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload() }} />}
  </>
}

function CustomerView({ k, onClose, onEdit, onChange }: { k: K; onClose: () => void; onEdit: () => void; onChange: () => void }) {
  const { me } = useSession(); const co = me!.company!; const admin = can(me, 'supervisa'); const toast = useToast()
  const { data, error, reload } = useLoad(async () => {
    const [b, s, r] = await Promise.all([rpc<number>('customer_balance', { p_customer: k.id }), sb.from('sales').select('id,number,created_at,total,status').eq('customer_id', k.id).order('created_at', { ascending: false }).limit(30),
      sb.from('receipts').select('id,created_at,method,method_id,amount_native,usd').eq('customer_id', k.id).order('created_at', { ascending: false }).limit(30)])
    if (s.error) throw new Error(s.error.message); if (r.error) throw new Error(r.error.message)
    return { bal: Number(b), sales: s.data as any[], receipts: r.data as any[] }
  }, [k.id])
  useCatalog(); const rcM = payMethods().filter((x) => x.kind !== 'credito')
  const [mk, setM] = useState(() => pmKey(rcM.find((x) => x.kind === 'pm') || rcM[0])); const sel = rcM.find((x) => pmKey(x) === mk) || rcM[0]; const m = sel.kind; const [amt, setAmt] = useState(''); const [busy, setBusy] = useState(false)
  if (!data) return <Modal title={k.name} onClose={onClose}><Loading error={error} /></Modal>
  const pay = async () => { const v = parseFloat(amt); if (!(v > 0)) return toast('Escribe el monto'); setBusy(true)
    try { await rpc('register_receipt', { p_customer: k.id, p_method: sel.id || sel.kind, p_amount: v }); toast('Abono registrado'); setAmt(''); reload(); onChange() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  const ph = (k.phone || '').replace(/\D/g, ''); const wa = ph.length >= (cfg().phonePrefix === '56' ? 9 : 10) ? `https://wa.me/${ph.startsWith(cfg().phonePrefix) ? ph : cfg().phonePrefix + ph.replace(/^0/, '')}?text=${encodeURIComponent(`Hola ${k.name.split(' ')[0]}, te saluda ${co.name}. Tu saldo pendiente es de ${usd(data.bal)} (${bs(data.bal, co.rate)} a la tasa de hoy). ¡Gracias!`)}` : ''
  const hist = [...data.sales.map((s) => ({ t: s.created_at, txt: `Compra ${s.number}${s.status !== 'ok' ? ' (' + (s.status === 'devuelta' ? 'devuelta' : 'devolución parcial') + ')' : ''}`, v: Number(s.total), neg: false })),
    ...data.receipts.map((r) => ({ t: r.created_at, txt: r.method === 'saldo' ? 'Nota de crédito (saldo a favor)' : 'Abono · ' + pmName(r.method_id, r.method), v: Number(r.usd), neg: true }))].sort((a, b) => b.t.localeCompare(a.t))
  return <Modal title={k.name} onClose={onClose} wide>
    <p className="sub" style={{ margin: 0 }}>{idFmt(k.doc) || 'Sin ' + cfg().idShort} · {k.phone || 'sin teléfono'} · lista {co.price_lists.find((l) => l.key === k.price_list)?.name || 'Detal'}{k.credit_limit ? ' · límite ' + usd(k.credit_limit) : ''}</p>
    <div className="kpis" style={{ margin: 0 }}><div className={'kpi' + (data.bal > 0 ? ' hi' : '')}><small>Saldo pendiente</small><span className="num">{usd(Math.max(0, data.bal))}</span><em>{bs(Math.max(0, data.bal), co.rate)}</em></div>
      <div className="kpi"><small>Total comprado</small><span className="num">{usd(data.sales.reduce((a, s) => a + Number(s.total), 0))}</span><em>{data.sales.length} compras recientes</em></div></div>
    {data.bal > 0 && <><div className="fgrid" style={{ alignItems: 'end' }}>
      <Field label="Método del abono" id="rc-m"><select id="rc-m" value={mk} onChange={(e) => setM(e.target.value)}>{rcM.map((x) => <option key={pmKey(x)} value={pmKey(x)}>{x.name}</option>)}</select></Field>
      <Field label={`Monto en ${curWord(m)}`} id="rc-a"><input id="rc-a" type="number" min={0} step={isCL() ? 1 : 0.01} inputMode={isCL() ? 'numeric' : 'decimal'} value={amt} onChange={(e) => setAmt(e.target.value)} /></Field></div>
      <div className="tools"><button className="btn" onClick={pay} disabled={busy}>Registrar abono</button>{wa && <a className="btn" style={{ background: '#128c4a', display: 'inline-grid', placeItems: 'center', textDecoration: 'none' }} href={wa} target="_blank" rel="noopener noreferrer">Cobrar por WhatsApp</a>}</div></>}
    {admin && <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={onEdit}>Editar datos del cliente</button>}
    <h3 style={{ margin: '4px 0 0' }}>Historial</h3>
    <div className="scroll"><table><tbody>{hist.map((h, i) => <tr key={i}><td className="sub">{fdate(h.t)}</td><td>{h.txt}</td><td className="r" style={{ color: h.neg ? 'var(--ok)' : undefined }}>{h.neg ? '−' : ''}{usd(h.v)}</td></tr>)}
      {!hist.length && <tr><td className="empty">Sin movimientos todavía.</td></tr>}</tbody></table></div>
  </Modal>
}

function CustomerModal({ k, all, onClose, onDone }: { k: K | null; all: K[]; onClose: () => void; onDone: () => void }) {
  const { me } = useSession(); const co = me!.company!; const admin = can(me, 'supervisa'); const toast = useToast()
  const [f, setF] = useState({ name: k?.name || '', doc: k?.doc || '', phone: k?.phone || '', list: k?.price_list || 'detal', limit: k?.credit_limit ? (k.credit_limit / 100).toFixed(isCL() ? 0 : 2) : '' }); const [busy, setBusy] = useState(false); const [fx, setFx] = useState(emptyFiscal(k as any))
  const save = async () => {
    if (!f.name.trim()) return toast('Escribe el nombre')
    if (docWarning(f.doc)) return toast(docWarning(f.doc))   // Chile: un RUT mal escrito no sirve para boleta nominativa ni factura
    const d = f.doc.replace(/\W/g, '').toUpperCase(); const dup = d && all.find((x) => x.id !== k?.id && (x.doc || '').replace(/\W/g, '').toUpperCase() === d)
    if (dup) return toast('Ya existe un cliente con ese ' + cfg().idLabel + ': ' + dup.name)
    const lim = Math.round((parseFloat(f.limit) || 0) * 100); if (lim < 0) return toast('El límite no puede ser negativo')
    const row: any = { name: f.name.trim(), doc: idFmt(f.doc.trim()) || null, phone: f.phone.trim() || null, ...fiscalRow(fx) }; if (admin) { row.price_list = f.list; row.credit_limit = lim }
    setBusy(true); const r = k ? await sb.from('customers').update(row).eq('id', k.id) : await sb.from('customers').insert({ ...row, company_id: co.id })
    setBusy(false); if (r.error) return toast(/duplicate|unique/i.test(r.error.message) ? 'Ya existe un cliente con ese ' + cfg().idLabel : r.error.message)
    toast(k ? 'Cliente actualizado' : 'Cliente guardado'); onDone()
  }
  return <Modal title={k ? 'Editar cliente' : 'Nuevo cliente'} onClose={onClose}><div className="fgrid">
    <Field label="Nombre o razón social" id="nk-n"><input id="nk-n" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <Field label={cfg().idLabel} id="nk-d"><input id="nk-d" maxLength={20} placeholder={cfg().idPlaceholder} value={f.doc} onChange={(e) => setF({ ...f, doc: e.target.value })} />{docWarning(f.doc) && <span className="note" style={{ color: 'var(--red)' }}>{docWarning(f.doc)}</span>}</Field>
    <Field label="Teléfono" id="nk-p"><input id="nk-p" type="tel" maxLength={20} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
    <FiscalFields f={fx} set={setFx} prefix="nk" />
    {admin && <><Field label="Lista de precios" id="nk-l"><select id="nk-l" value={f.list} onChange={(e) => setF({ ...f, list: e.target.value })}>{co.price_lists.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></Field>
      <Field label="Límite de crédito ($, vacío = sin límite)" id="nk-lim"><input id="nk-lim" type="number" min={0} step={isCL() ? 1 : 0.01} inputMode={isCL() ? 'numeric' : 'decimal'} value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} /></Field></>}</div>
    {!admin && <p className="note">La lista de precios y el límite de crédito los asigna el administrador.</p>}
    <button className="btn big" onClick={save} disabled={busy}>Guardar cliente</button></Modal>
}

