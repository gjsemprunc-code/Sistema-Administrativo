import { isCL } from '../../lib/country'
import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { usd, fdate } from '../../lib/format'
import { curWord, fmtNative, payMethods, pmKey, pmSend, type Method } from '../../lib/pos'
import { EXPENSE_CATS } from '../../lib/data'
import { useLoad, Loading, Modal, Field, useToast } from '../../ui/kit'

async function load() {
  const [e, u] = await Promise.all([sb.from('expenses').select('*').order('created_at', { ascending: false }).limit(500), sb.from('profiles').select('id,name')])
  if (e.error) throw new Error(e.error.message); if (u.error) throw new Error(u.error.message)
  return { list: e.data as any[], users: u.data as any[] }
}

export default function Gastos() {
  const { data, error, reload } = useLoad(load, []); const [nw, setNw] = useState(false)
  if (!data) return <Loading error={error} />
  const now = new Date(); const mo = data.list.filter((x) => new Date(x.created_at).getMonth() === now.getMonth() && new Date(x.created_at).getFullYear() === now.getFullYear())
  const g = mo.filter((x) => x.kind !== 'retiro'), r = mo.filter((x) => x.kind === 'retiro'); const by: Record<string, number> = {}
  g.forEach((x) => by[x.category] = (by[x.category] || 0) + Number(x.usd)); const mx = Math.max(1, ...Object.values(by))
  const uname = (id: string) => data.users.find((u) => u.id === id)?.name || '—'
  return <>
    <div className="kpis"><div className="kpi hi"><small>Gastos del mes</small><span className="num">{usd(g.reduce((a, x) => a + Number(x.usd), 0))}</span><em>{g.length} registros</em></div>
      <div className="kpi"><small>Retiros del dueño este mes</small><span className="num">{usd(r.reduce((a, x) => a + Number(x.usd), 0))}</span><em>no son gasto del negocio</em></div></div>
    <div className="cols"><div className="panel"><div className="mh"><h3 style={{ margin: 0 }}>Registro</h3><button className="btn sm" onClick={() => setNw(true)}>+ Registrar gasto</button></div>
      <div className="scroll"><table><thead><tr><th>Fecha</th><th>Concepto</th><th className="hide-s">Registró</th><th className="r">Monto</th></tr></thead><tbody>
        {data.list.slice(0, 200).map((x) => <tr key={x.id}><td className="sub">{fdate(x.created_at)}</td><td>{x.kind === 'retiro' && <span className="badge">Retiro</span>} {x.category}<br /><span className="sub">{x.description}{x.shift_id ? ' · desde caja' : ''}</span></td>
          <td className="hide-s sub">{uname(x.user_id)}</td><td className="r">{fmtNative(Number(x.amount_native), x.method as Method)}<br /><span className="sub">{usd(Number(x.usd))}</span></td></tr>)}
        {!data.list.length && <tr><td colSpan={4} className="empty">Aún no hay gastos registrados.</td></tr>}</tbody></table></div></div>
      <div className="panel"><h3>Gastos del mes por categoría</h3><div className="blist">{Object.entries(by).sort((a, b) => b[1] - a[1]).map(([c, v]) => <div className="brow" key={c}><span>{c}</span><b className="r">{usd(v)}</b><i><b style={{ width: (v / mx * 100) + '%' }} /></i></div>)}
        {!Object.keys(by).length && <p className="empty">Sin gastos este mes.</p>}</div><p className="note" style={{ marginTop: 10 }}>El reporte de Utilidad neta descuenta estos gastos de la ganancia de las ventas.</p></div></div>
    {nw && <NewExpense onClose={() => setNw(false)} onDone={() => { setNw(false); reload() }} />}
  </>
}

function NewExpense({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const exM = payMethods().filter((m) => m.kind !== 'credito'); const [f, setF] = useState({ category: EXPENSE_CATS[0], method: pmKey(exM.find((m) => m.kind === 'pm') || exM[0]), amount: '', description: '' }); const [busy, setBusy] = useState(false)
  const save = async () => { const a = parseFloat(f.amount); if (!(a > 0)) return toast('Escribe el monto'); if (f.description.trim().length < 2) return toast('Escribe una descripción'); setBusy(true)
    try { await rpc('register_expense', { p: { kind: 'gasto', category: f.category, ...pmSend(exM, f.method), amount_native: a, description: f.description.trim(), from_shift: false } }); toast('Gasto registrado'); onDone() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <Modal title="Registrar gasto" onClose={onClose}><div className="fgrid">
    <Field label="Categoría" id="ex-c"><select id="ex-c" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{EXPENSE_CATS.map((c) => <option key={c}>{c}</option>)}</select></Field>
    <Field label="Pagado con" id="ex-m"><select id="ex-m" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{exM.map((m) => <option key={pmKey(m)} value={pmKey(m)}>{m.name}</option>)}</select></Field>
    <Field label={`Monto en ${curWord(pmSend(exM, f.method).method)}`} id="ex-a"><input id="ex-a" type="number" min={0} step={isCL() ? 1 : 0.01} inputMode={isCL() ? 'numeric' : 'decimal'} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
    <Field label="Descripción" id="ex-d"><input id="ex-d" maxLength={80} placeholder="Ej.: alquiler de noviembre" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
    <p className="note">Los gastos pagados desde la caja los registra el cajero en su turno; aquí van los pagados por banco o fuera de la caja.</p>
    <button className="btn big" onClick={save} disabled={busy}>Guardar gasto</button></Modal>
}
