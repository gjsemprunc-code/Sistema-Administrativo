// Configuración → Métodos de pago: el catálogo del comercio (nombre, tipo, referencia, activo y orden).
import { useState } from 'react'
import { rpc } from '../lib/supabase'
import { useSession } from '../lib/session'
import { useCatalog, loadCatalog, kindLabel, type PM, type Method } from '../lib/pos'
import { isCL } from '../lib/country'
import { Modal, Field, useToast } from './kit'

const KINDS = (): Method[] => (isCL() ? ['usd', 'pm', 'pos', 'credito'] : ['usd', 'ves', 'pm', 'pos', 'zelle', 'credito'])
const HINT: Record<Method, string> = {
  usd: isCL() ? 'Se cuenta en la caja con los billetes.' : 'Dólares en billetes. Paga IGTF si está activo. Se cuenta en la caja.',
  ves: 'Bolívares en billetes. Se cuenta en la caja.',
  pm: 'En moneda local. Se cuadra con el banco; el administrador puede verificar la referencia.',
  pos: 'En moneda local. Se cuadra con el cierre del punto o del banco.',
  zelle: 'En dólares (Zelle, Binance, PayPal…). Paga IGTF si está activo. Se cuadra con la cuenta.',
  credito: 'La venta queda como deuda del cliente. No entra a la caja. Solo puede haber uno.',
}

export default function PayMethods() {
  const { me } = useSession(); const toast = useToast(); const list = useCatalog(); const [ed, setEd] = useState<PM | 'nuevo' | null>(null); const [busy, setBusy] = useState(false)
  const save = async (p: Record<string, unknown>, ok: string) => {
    setBusy(true)
    try { await rpc('save_payment_method', { p }); await loadCatalog(me!.id); toast(ok); return true } catch (e: any) { toast(e.message); return false } finally { setBusy(false) }
  }
  const move = (i: number, d: number) => { const a = list[i], b = list[i + d]; if (!a || !b) return
    Promise.all([rpc('save_payment_method', { p: { id: a.id, name: a.name, sort: b.sort } }), rpc('save_payment_method', { p: { id: b.id, name: b.name, sort: a.sort === b.sort ? a.sort + d : a.sort } })])
      .then(() => loadCatalog(me!.id)).catch((e) => toast(e.message)) }
  return <>
    <p className="note">Los botones de cobro aparecen en este orden. El <b>tipo</b> decide la moneda, {isCL() ? '' : 'el IGTF '}y cómo se cuadra en la caja; el nombre es libre (por ejemplo, «Punto Banesco» y «Punto Mercantil» por separado).</p>
    <table><tbody>{list.map((m, i) => <tr key={m.id} style={{ opacity: m.active ? 1 : 0.55 }}>
      <td><b>{m.name}</b>{!m.active && <span className="badge" style={{ marginLeft: 6 }}>Inactivo</span>}<br /><span className="sub">{kindLabel(m.kind)}{m.need_ref ? ' · pide referencia' : ''}</span></td>
      <td className="r" style={{ whiteSpace: 'nowrap' }}>
        <button className="btn sm ghost" aria-label={'Subir ' + m.name} disabled={!i} onClick={() => move(i, -1)}>↑</button>{' '}
        <button className="btn sm ghost" aria-label={'Bajar ' + m.name} disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>{' '}
        <button className="btn sm ghost" onClick={() => setEd(m)}>Editar</button></td></tr>)}</tbody></table>
    <div className="tools" style={{ marginTop: 10 }}><button className="btn ghost" onClick={() => setEd('nuevo')}>+ Nuevo método</button></div>
    {ed && <Edit m={ed === 'nuevo' ? null : ed} busy={busy} onClose={() => setEd(null)}
      onSave={async (p) => { if (await save(p, ed === 'nuevo' ? 'Método creado' : 'Método actualizado')) setEd(null) }} />}
  </>
}

function Edit({ m, busy, onClose, onSave }: { m: PM | null; busy: boolean; onClose: () => void; onSave: (p: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ name: m?.name || '', kind: (m?.kind || 'pm') as Method, need_ref: m ? m.need_ref : !isCL(), active: m ? m.active : true })
  return <Modal title={m ? 'Editar ' + m.name : 'Nuevo método de pago'} onClose={onClose}><div className="fgrid">
    <Field label="Nombre que verá el cajero" id="pm-n"><input id="pm-n" maxLength={40} placeholder="Ej.: Punto Mercantil, Binance" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <Field label="Tipo" id="pm-k"><select id="pm-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Method })}>{KINDS().map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}</select></Field></div>
    <p className="note" style={{ marginTop: 0 }}>{HINT[f.kind]}{m && ' Si el método ya tiene movimientos, su tipo no se puede cambiar.'}</p>
    {f.kind !== 'credito' && f.kind !== 'usd' && f.kind !== 'ves' && <label className="check"><input type="checkbox" checked={f.need_ref} onChange={(e) => setF({ ...f, need_ref: e.target.checked })} /> Exigir número de referencia al cobrar</label>}
    {m && <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Activo (aparece al cobrar)</label>}
    <button className="btn big" disabled={busy || f.name.trim().length < 2} onClick={() => onSave({ id: m?.id, name: f.name.trim(), kind: f.kind, need_ref: ['pm', 'pos', 'zelle'].includes(f.kind) && f.need_ref, active: f.active })}>Guardar</button>
  </Modal>
}
