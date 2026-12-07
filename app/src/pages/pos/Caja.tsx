import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { usd, num, fdate, ftime } from '../../lib/format'
import { methods, M, fmtNative, type Method } from '../../lib/pos'
import { isCL, CASH_DEN, cashTol } from '../../lib/country'
import { useLoad, Loading, Modal, Field, useToast } from '../../ui/kit'
import { OpenShift } from './Vender'

// billetes y monedas a contar: Venezuela $ y Bs; Chile solo pesos
const DEN = new Proxy({} as Record<'usd' | 'ves', number[]>, { get: (_t, k) => (k === 'usd' ? (isCL() ? CASH_DEN.CL : CASH_DEN.VE_usd) : isCL() ? [] : CASH_DEN.VE_ves) })
const denLabel = (c: 'usd' | 'ves', d: number) => (c === 'ves' ? 'Bs ' + d : isCL() ? '$' + d.toLocaleString('es-CL') : '$' + d)
const CATS = ['Transporte o flete', 'Compras menores', 'Servicios (luz, agua, internet)', 'Mantenimiento', 'Alquiler', 'Nómina', 'Impuestos', 'Otros']
const cashMethods = () => (['usd', 'ves', 'pm', 'pos', 'zelle'] as Method[]).filter((k) => methods().some((m) => m.k === k))

async function load(uid: string, admin: boolean) {
  const mine = await sb.from('shifts').select('*').eq('user_id', uid).eq('status', 'abierto').maybeSingle()
  if (mine.error) throw new Error(mine.error.message)
  const shift = mine.data as any
  const [exp, outs] = shift ? await Promise.all([rpc<Record<string, number>>('shift_expected', { p_shift: shift.id }), sb.from('expenses').select('*').eq('shift_id', shift.id).order('created_at')]) : [null, { data: [] as any[] }]
  let adminData: any = null
  if (admin) {
    const wk = new Date(Date.now() - 7 * 864e5).toISOString()
    const [sh, pr, pay] = await Promise.all([
      sb.from('shifts').select('*').order('opened_at', { ascending: false }).limit(40),
      sb.from('profiles').select('id,name'),
      sb.from('payments').select('id,method,amount_native,reference,verified,sales!inner(number,created_at)').in('method', ['pm', 'zelle', 'pos']).gte('sales.created_at', wk).limit(200),
    ])
    for (const r of [sh, pr, pay]) if (r.error) throw new Error(r.error.message)
    adminData = { shifts: sh.data as any[], users: pr.data as any[], pays: (pay.data as any[]).sort((a, b) => b.sales.created_at.localeCompare(a.sales.created_at)) }
  }
  return { shift, expected: exp as Record<string, number> | null, outs: (outs as any).data as any[], admin: adminData }
}

export default function Caja() {
  const { me } = useSession(); const admin = me!.role === 'admin'; const toast = useToast()
  const { data, error, reload } = useLoad(() => load(me!.id, admin), [])
  const [den, setDen] = useState<Record<string, number>>({}); const [other, setOther] = useState<Record<string, string>>({})
  const [out, setOut] = useState(false); const [force, setForce] = useState<any>(null); const [busy, setBusy] = useState(false)
  if (!data) return <Loading error={error} />
  const e = data.expected
  const cash = (c: 'usd' | 'ves') => DEN[c].reduce((a, d) => a + d * Math.max(0, den[c + d] || 0), 0)
  const counted: Record<string, number> = { usd: cash('usd'), ves: cash('ves'), pm: parseFloat(other.pm ?? String(e?.pm ?? 0)) || 0, pos: parseFloat(other.pos ?? String(e?.pos ?? 0)) || 0, zelle: parseFloat(other.zelle ?? String(e?.zelle ?? 0)) || 0 }
  const counting = DEN.usd.some((d) => den['usd' + d]) || DEN.ves.some((d) => den['ves' + d])
  const diff = (k: string) => { if ((k === 'usd' || k === 'ves') && !counting) return <span className="sub">—</span>; const d = counted[k] - Number(e![k]); return Math.abs(d) < (k === 'usd' ? cashTol() : 0.01) ? <span className="badge ok">{Math.abs(d) >= 0.01 ? 'Cuadra (redondeo)' : 'Cuadra'}</span> : <span className="badge red">{d > 0 ? '+' : ''}{fmtNative(d, k as Method)}</span> }
  const close = async () => {
    if (!counting) return toast('Cuenta los billetes antes de cerrar'); setBusy(true)
    try { const r = await rpc('close_shift', { p_counted: counted }); setDen({}); setOther({}); toast(Math.abs(r.diff_usd) < cashTol() && Math.abs(r.diff_ves) < 0.01 ? 'Turno cerrado: la caja cuadra' : 'Turno cerrado con diferencia; el administrador la verá'); reload() }
    catch (x: any) { toast(x.message) } finally { setBusy(false) }
  }
  const uname = (id: string) => data.admin?.users.find((u: any) => u.id === id)?.name || (id === me!.id ? me!.name : '—')

  return <>
    {!data.shift ? <OpenShift onDone={reload} /> : <>
      <div className="kpis"><div className="kpi hi"><small>Turno abierto desde</small><span className="num">{ftime(data.shift.opened_at)}</span><em>{fdate(data.shift.opened_at)} · {me!.name}</em></div>
        <div className="kpi"><small>{isCL() ? 'Efectivo esperado' : 'Efectivo $ esperado'}</small><span className="num">{usd(Math.round(Number(e!.usd) * 100))}</span><em>incluye fondo {usd(Math.round(Number(data.shift.fund_usd) * 100))}</em></div>
        {!isCL() && <div className="kpi"><small>Efectivo Bs esperado</small><span className="num">Bs {num(Number(e!.ves))}</span><em>incluye fondo Bs {num(Number(data.shift.fund_ves))}</em></div>}</div>
      <div className="cols">
        <div className="panel"><h3>Cuenta los billetes</h3><div className="fgrid">{(isCL() ? ['usd'] as const : ['usd', 'ves'] as const).map((c) => <div key={c}><p className="fl" style={{ margin: '0 0 6px' }}>{isCL() ? 'Billetes y monedas' : c === 'usd' ? 'Dólares' : 'Bolívares'}</p>
          {DEN[c].map((d) => <div key={d} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}><span style={{ width: isCL() ? 84 : 64 }} className="r">{denLabel(c, d)}</span><span>×</span>
            <input className="inp" style={{ width: 80 }} type="number" min={0} step={1} inputMode="numeric" aria-label={`Billetes de ${denLabel(c, d)}`} value={den[c + d] || ''} onChange={(ev) => setDen({ ...den, [c + d]: Math.max(0, parseInt(ev.target.value) || 0) })} /></div>)}
          <p style={{ margin: '6px 0 0' }}>Total: <b>{c === 'usd' ? usd(cash('usd') * 100) : 'Bs ' + num(cash('ves'))}</b></p></div>)}</div></div>
        <div className="panel"><h3>Cierre del turno</h3><div className="scroll"><table><thead><tr><th>Método</th><th className="r">Debería haber</th><th className="r">Contado</th><th className="r">Diferencia</th></tr></thead><tbody>
          {cashMethods().map((k) => <tr key={k}><td>{M[k].n}{Number(e![k]) < 0 && <><br /><span className="sub">incluye reintegros enviados al cliente</span></>}</td><td className="r">{fmtNative(Number(e![k]), k)}</td>
            <td className="r">{k === 'usd' || k === 'ves' ? <span>{counting ? fmtNative(counted[k], k) : <span className="sub">cuenta billetes</span>}</span>
              : <input className="inp" style={{ width: 88, textAlign: 'right' }} type="number" step={isCL() ? 1 : 0.01} inputMode={isCL() ? 'numeric' : 'decimal'} aria-label={'Contado ' + M[k].n} value={other[k] ?? Number(e![k]).toFixed(isCL() ? 0 : 2)} onChange={(ev) => setOther({ ...other, [k]: ev.target.value })} />}</td><td className="r">{diff(k)}</td></tr>)}</tbody></table></div>
          <p className="note" style={{ marginTop: 8 }}>{isCL() ? 'Diferencias menores a $10 en efectivo se toman como redondeo (Ley 20.956). Las transferencias y los pagos con tarjeta se cuadran con el banco en la conciliación.' : 'Pago Móvil, Zelle y punto se cuadran con el banco en la conciliación.'}</p>
          <button className="btn big" style={{ marginTop: 10 }} onClick={close} disabled={busy}>Cerrar turno</button></div>
      </div>
      <div className="panel" style={{ marginTop: 16 }}><div className="mh"><h3 style={{ margin: 0 }}>Retiros y gastos del turno</h3><button className="btn sm" onClick={() => setOut(true)}>+ Retiro o gasto</button></div>
        {data.outs.length ? <table><tbody>{data.outs.map((x) => <tr key={x.id}><td>{x.kind === 'retiro' ? 'Retiro' : 'Gasto'} · {x.category}<br /><span className="sub">{x.description} · {ftime(x.created_at)}</span></td><td className="r">−{fmtNative(Number(x.amount_native), x.method)}</td></tr>)}</tbody></table>
          : <p className="empty">Si sacas efectivo de la caja (flete, compra menor o retiro del dueño), regístralo aquí para que la caja cuadre.</p>}</div>
    </>}

    {data.admin && <div className="cols" style={{ marginTop: 16 }}>
      <div className="panel"><h3>Turnos</h3>
        {data.admin.shifts.filter((s: any) => s.status === 'abierto' && s.user_id !== me!.id).map((s: any) => <div key={s.id} className="mh" style={{ margin: '0 0 8px' }}><span><span className="badge tag">En curso</span> {uname(s.user_id)} desde {fdate(s.opened_at)} {ftime(s.opened_at)}</span><button className="btn sm ghost" onClick={() => setForce(s)}>Cerrar turno</button></div>)}
        <div className="scroll"><table><thead><tr><th>Cajero</th><th>Fecha</th><th className="r">{isCL() ? 'Efectivo' : 'Efectivo $'}</th>{!isCL() && <th className="r">Efectivo Bs</th>}</tr></thead><tbody>
          {data.admin.shifts.filter((s: any) => s.status === 'cerrado').map((s: any) => { const d = (k: string) => { const v = Number(s.counted[k]) - Number(s.expected[k]); return Math.abs(v) < (k === 'usd' ? cashTol() : 0.01) ? <span className="badge ok">{Math.abs(v) >= 0.01 ? 'Cuadra (redondeo)' : 'Cuadra'}</span> : <span className="badge red">{v > 0 ? '+' : ''}{fmtNative(v, k as Method)}</span> }
            return <tr key={s.id}><td>{uname(s.user_id)}{s.closed_by && s.closed_by !== s.user_id && <><br /><span className="sub">cerrado por {uname(s.closed_by)}</span></>}</td><td className="sub">{fdate(s.closed_at)} {ftime(s.opened_at)}–{ftime(s.closed_at)}</td><td className="r">{d('usd')}</td>{!isCL() && <td className="r">{d('ves')}</td>}</tr> })}
          {!data.admin.shifts.some((s: any) => s.status === 'cerrado') && <tr><td colSpan={4} className="empty">Aún no hay turnos cerrados.</td></tr>}</tbody></table></div></div>
      <div className="panel"><h3>Conciliación de pagos (7 días)</h3><p className="note" style={{ marginBottom: 8 }}>{data.admin.pays.filter((x: any) => !x.verified).length} pagos por verificar contra el banco. Marca cada referencia cuando la veas en tu estado de cuenta.</p>
        <div className="scroll" style={{ maxHeight: 420, overflowY: 'auto' }}><table><tbody>{data.admin.pays.map((x: any) => <tr key={x.id}><td><b>{M[x.method as Method].n}</b> · ref. {x.reference || '—'}<br /><span className="sub">{fdate(x.sales.created_at)} · {x.sales.number}</span></td><td className="r">{fmtNative(Number(x.amount_native), x.method)}</td>
          <td className="r">{x.verified ? <span className="badge ok">Verificado</span> : <button className="btn sm" onClick={async () => { try { await rpc('verify_payment', { p_payment: x.id }); toast('Pago verificado'); reload() } catch (er: any) { toast(er.message) } }}>Verificar</button>}</td></tr>)}
          {!data.admin.pays.length && <tr><td className="empty">Sin pagos con referencia en los últimos 7 días.</td></tr>}</tbody></table></div></div>
    </div>}
    {out && <OutModal onClose={() => setOut(false)} onDone={() => { setOut(false); reload() }} />}
    {force && <ForceClose shift={force} name={uname(force.user_id)} onClose={() => setForce(null)} onDone={() => { setForce(null); reload() }} />}
  </>
}

function OutModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [f, setF] = useState({ kind: 'gasto', category: CATS[0], method: 'usd', amount: '', description: '' }); const [busy, setBusy] = useState(false)
  const save = async () => {
    const a = parseFloat(f.amount); if (!(a > 0)) return toast('Escribe el monto'); if (f.description.trim().length < 2) return toast('Escribe una descripción')
    setBusy(true); try { await rpc('register_expense', { p: { kind: f.kind, category: f.category, method: f.method, amount_native: a, description: f.description.trim(), from_shift: true } }); toast(f.kind === 'retiro' ? 'Retiro registrado' : 'Gasto registrado'); onDone() }
    catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }
  return <Modal title="Retiro o gasto del turno" onClose={onClose}><div className="fgrid">
    <Field label="Tipo" id="ex-k"><select id="ex-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="gasto">Gasto del negocio</option><option value="retiro">Retiro de efectivo (dueño o depósito)</option></select></Field>
    <Field label="Categoría" id="ex-c"><select id="ex-c" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></Field>
    <Field label="Pagado con" id="ex-m"><select id="ex-m" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{methods().filter((m) => m.k !== 'credito').map((m) => <option key={m.k} value={m.k}>{m.n}</option>)}</select></Field>
    <Field label="Monto (moneda del método)" id="ex-a"><input id="ex-a" type="number" min={0} step={isCL() ? 1 : 0.01} inputMode={isCL() ? 'numeric' : 'decimal'} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
    <Field label="Descripción" id="ex-d" full><input id="ex-d" maxLength={80} placeholder="Ej.: flete de mercancía" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
    <button className="btn big" onClick={save} disabled={busy}>Guardar</button></Modal>
}

function ForceClose({ shift, name, onClose, onDone }: { shift: any; name: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const { data: e, error } = useLoad(() => rpc<Record<string, number>>('shift_expected', { p_shift: shift.id }), [shift.id])
  const [u, setU] = useState<string | null>(null); const [v, setV] = useState<string | null>(null); const [busy, setBusy] = useState(false)
  if (!e) return <Modal title={'Cerrar turno de ' + name} onClose={onClose}><Loading error={error} /></Modal>
  const save = async () => { setBusy(true); try { await rpc('force_close_shift', { p_shift: shift.id, p_counted: { usd: parseFloat(u ?? String(e.usd)) || 0, ves: parseFloat(v ?? String(e.ves)) || 0 } }); toast('Turno cerrado'); onDone() } catch (x: any) { toast(x.message) } finally { setBusy(false) } }
  return <Modal title={'Cerrar turno de ' + name} onClose={onClose}><p className="note">Cuenta el efectivo que dejó el cajero. {isCL() ? 'Diferencias menores a $10 en efectivo se toman como redondeo (Ley 20.956). Las transferencias y la tarjeta se toman como esperadas.' : 'Pago Móvil, punto y Zelle se toman como esperados.'}</p>
    <table><tbody><tr><td>{isCL() ? 'Efectivo esperado' : 'Efectivo $ esperado'}</td><td className="r">{fmtNative(Number(e.usd), 'usd')}</td><td className="r"><input className="inp" style={{ width: 110, textAlign: 'right' }} type="number" min={0} step="0.01" aria-label="Efectivo $ contado" value={u ?? Number(e.usd).toFixed(isCL() ? 0 : 2)} onChange={(x) => setU(x.target.value)} /></td></tr>
      {!isCL() && <tr><td>Efectivo Bs esperado</td><td className="r">{fmtNative(Number(e.ves), 'ves')}</td><td className="r"><input className="inp" style={{ width: 110, textAlign: 'right' }} type="number" min={0} step="0.01" aria-label="Efectivo Bs contado" value={v ?? Number(e.ves).toFixed(isCL() ? 0 : 2)} onChange={(x) => setV(x.target.value)} /></td></tr>}</tbody></table>
    <button className="btn big" onClick={save} disabled={busy}>Cerrar turno</button></Modal>
}
