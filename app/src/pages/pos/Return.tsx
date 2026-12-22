import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { can } from '../../lib/menus'
import { usd, bs } from '../../lib/format'
import { Modal, Field, useLoad, Loading, useToast } from '../../ui/kit'
import { kindName } from '../../lib/pos'

const REASONS = ['Producto defectuoso', 'Cambio por otro producto', 'Error en la venta', 'Cliente se arrepintió']

async function returned(saleId: string) {
  const { data, error } = await sb.from('credit_notes').select('credit_note_items(product_id,qty)').eq('sale_id', saleId)
  if (error) throw new Error(error.message)
  const m: Record<string, number> = {}
  ;(data as any[]).forEach((n) => n.credit_note_items.forEach((i: any) => m[i.product_id] = (m[i.product_id] || 0) + Number(i.qty)))
  return m
}

/** Devolución parcial o total. El vendedor necesita usuario y clave de un administrador (se verifican en el servidor). */
export default function ReturnModal({ sale, onClose, onDone }: { sale: any; onClose: () => void; onDone: (num: string) => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast(); const admin = can(me, 'supervisa')
  const { data: done, error } = useLoad(() => returned(sale.id), [sale.id])
  const credit = (sale.payments as any[]).some((p) => p.method === 'credito')
  const [qty, setQty] = useState<Record<string, number>>({}); const [reason, setReason] = useState(REASONS[0])
  const [method, setMethod] = useState(credit ? 'saldo' : 'usd'); const [restock, setRestock] = useState(true)
  const [au, setAu] = useState(''); const [ap, setAp] = useState(''); const [busy, setBusy] = useState(false)
  if (!done) return <Modal title="Devolución" onClose={onClose}><Loading error={error} /></Modal>
  const items = sale.sale_items as any[]
  let sub = 0, iva = 0
  items.forEach((i) => { const q = qty[i.product_id] || 0; const v = Math.round(i.price * q); sub += v; iva += Math.round(v * Number(i.tax_rate) / 100) })
  const total = sub + iva
  const save = async () => {
    if (!total) return toast('Indica cuántas unidades se devuelven')
    if (!admin && (!au || !ap)) return toast('El administrador debe escribir su usuario y contraseña')
    setBusy(true)
    try {
      const r = await rpc('create_credit_note', { p: { sale_id: sale.id, items: Object.entries(qty).filter(([, q]) => q > 0).map(([product_id, q]) => ({ product_id, qty: q })), reason, refund_method: method, restock, auth_username: admin ? undefined : au.trim().toLowerCase(), auth_password: admin ? undefined : ap } })
      onDone(r.number)
    } catch (e: any) { toast(e.message); setBusy(false) }
  }
  return <Modal title={'Devolución · ' + sale.number} onClose={onClose} wide>
    <p className="note">Elige qué se devuelve. Se emite una nota de crédito: la venta original no se borra ni se modifica.</p>
    <div className="scroll"><table><thead><tr><th>Producto</th><th className="r">Vendido</th><th className="r">Devolver</th></tr></thead><tbody>
      {items.map((i) => { const left = Number(i.qty) - (done[i.product_id] || 0)
        return <tr key={i.id}><td>{i.name}<br /><span className="sub">{usd(i.price)} c/u{Number(i.tax_rate) ? ' + IVA' : ''}</span></td>
          <td className="r">{Number(i.qty)}{left < Number(i.qty) && <><br /><span className="sub">ya devueltos {Number(i.qty) - left}</span></>}</td>
          <td className="r"><input className="inp" style={{ width: 72, textAlign: 'right' }} type="number" min={0} max={left} step={1} disabled={!left} aria-label={'Devolver ' + i.name} value={qty[i.product_id] || ''} placeholder="0"
            onChange={(e) => setQty({ ...qty, [i.product_id]: Math.min(Math.max(0, parseFloat(e.target.value) || 0), left) })} /></td></tr> })}</tbody></table></div>
    <div className="fgrid">
      <Field label="Motivo" id="rt-r"><select id="rt-r" value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
      <Field label="Reintegro" id="rt-m"><select id="rt-m" value={method} onChange={(e) => setMethod(e.target.value)} disabled={credit}>
        {credit ? <option value="saldo">Descontar de la deuda del cliente</option> : <>{(co.country === 'CL' ? ['usd', 'pm'] : ['usd', 'ves', 'pm']).map((k) => <option key={k} value={k}>{kindName(k as 'usd')}</option>)}{sale.customer_id && <option value="saldo">Saldo a favor del cliente</option>}</>}</select></Field>
    </div>
    {credit && <p className="note">Esta venta fue a crédito: la devolución se descuenta de lo que debe el cliente.</p>}
    <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} /> Regresar los productos al inventario (desmarcar si están dañados)</label>
    {!admin && <div className="panel" style={{ background: 'var(--zone)', border: 0 }}><b>Autorización del supervisor o administrador</b><p className="note">Un supervisor o el administrador escribe su usuario y contraseña en este equipo. Se verifica en el servidor y queda registrado.</p>
      <div className="fgrid"><Field label="Usuario del supervisor o administrador" id="au-u"><input id="au-u" autoCapitalize="none" autoComplete="off" value={au} onChange={(e) => setAu(e.target.value)} /></Field>
        <Field label="Contraseña" id="au-p"><input id="au-p" type="password" autoComplete="off" value={ap} onChange={(e) => setAp(e.target.value)} /></Field></div></div>}
    <div className="pstat okk">Total a reintegrar: <b>{usd(total)}</b>{co.country !== 'CL' && (method === 'ves' || method === 'pm') && <> · {bs(total, co.rate)}</>}</div>
    <button className="btn big" onClick={save} disabled={busy || !total}>{busy ? 'Emitiendo…' : 'Emitir nota de crédito'}</button>
  </Modal>
}
