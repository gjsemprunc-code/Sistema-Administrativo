import { useState } from 'react'
import { useSession } from '../../lib/session'
import { usd, bs, num } from '../../lib/format'
import { M, curWord, FX, addPay, suggest, igtfPct, fmtNative, payMethods, useCatalog, pmKey, type PM, type Pay, type Method, type Customer } from '../../lib/pos'
import { isCL, rutOk, BOLETA_RUT_CENTS, fiscalMissing } from '../../lib/country'
import { Modal, useToast } from '../../ui/kit'
import { facturaFalta } from '../../ui/FiscalFields'
import { can } from '../../lib/menus'

export default function PayModal({ total, customer, balance, overdue = 0, offline, discAuth = '', onClose, onPaid }: {
  total: number; customer: Customer | null; balance: number; overdue?: number; offline?: boolean; discAuth?: string; onClose: () => void
  onPaid: (payments: { method: Method; method_id?: string; label?: string; amount_native: number; reference?: string }[], changeCur: 'USD' | 'VES', docType: 'nota' | 'boleta' | 'factura', auth?: { auth_username: string; auth_password: string }) => Promise<void>
}) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast()
  useCatalog(); const list = payMethods()
  const [pays, setPays] = useState<Pay[]>([]); const [mid, setMid] = useState(() => pmKey(list[0])); const sel = list.find((x) => pmKey(x) === mid) || list[0]; const m: Method = sel.kind; const [vcur, setVcur] = useState<'USD' | 'VES'>('USD'); const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const paid = pays.reduce((a, p) => a + p.base, 0), rem = total - paid, igtf = pays.reduce((a, p) => a + p.igtf, 0)
  const [amt, setAmt] = useState(() => suggest(total, list[0].kind, co.rate, igtfPct(co))); const [ref, setRef] = useState('')
  const pickM = (x: PM) => { setMid(pmKey(x)); setAmt(suggest(rem, x.kind, co.rate, igtfPct(co))); setRef('') }
  const fiscalOn = !!co.fiscal_provider
  // crédito sobre el límite: lo autoriza un supervisor o administrador (el que vende, o con su usuario y clave)
  const boss = can(me, 'supervisa'); const [over, setOver] = useState(false); const [au, setAu] = useState(''); const [ap, setAp] = useState('')
  const [docType, setDocType] = useState<'nota' | 'boleta' | 'factura'>(!fiscalOn ? 'nota' : isCL() ? 'boleta' : 'factura')
  const fx = co.igtf && FX.includes(m)
  const add = () => {
    const v = parseFloat(amt); if (!(v > 0)) return toast('Escribe un monto')
    if (sel.need_ref && ref.trim().length < 4) return toast('Escribe la referencia del pago (mínimo 4 dígitos)')
    if (m === 'credito') {
      if (offline) return toast('Las ventas a crédito requieren conexión a internet')
      if (!customer) return toast('Para vender a crédito selecciona un cliente')
      const p = addPay(pays, total, m, v, co.rate, igtfPct(co))
      const disp = customer.credit_limit - balance - pays.filter((x) => x.method === 'credito').reduce((a, x) => a + x.base, 0)
      if (overdue > 0) {   // deuda vencida: la venta a crédito la autoriza un supervisor o el administrador
        if (boss) toast(`${customer.name} tiene deuda vencida de ${usd(overdue)}: queda registrado que lo autorizaste`)
        else if (!over || !au.trim() || !ap) { setOver(true); return toast(`${customer.name} tiene deuda vencida de ${usd(overdue)}. Para venderle a crédito, un supervisor o administrador debe autorizar con su usuario y clave.`) }
      }
      if (customer.credit_limit > 0 && p.base > disp) {
        if (boss) toast(`Sobre el límite de crédito de ${customer.name} (disponible ${usd(Math.max(0, disp))}): queda registrado que lo autorizaste`)
        else if (!over || !au.trim() || !ap) { setOver(true); return toast(`Supera el límite de crédito de ${customer.name} (disponible ${usd(Math.max(0, disp))}). Para continuar, un supervisor o administrador debe autorizar con su usuario y clave.`) }
      }
    }
    const p = { ...addPay(pays, total, m, v, co.rate, igtfPct(co), ref.trim() || undefined), method_id: sel.id || undefined, label: sel.name }; const next = [...pays, p]; setPays(next)
    const r2 = total - next.reduce((a, x) => a + x.base, 0); setAmt(suggest(r2, m, co.rate, igtfPct(co))); setRef('')
  }
  const confirm = async () => {
    setBusy(true); setErr('')
    if (discAuth && offline) { toast('Un descuento sobre tu tope necesita conexión a internet para autorizarlo'); setBusy(false); return }
    if (discAuth && (!au.trim() || !ap)) { toast(`El descuento supera tu tope (${discAuth}). Un supervisor o administrador debe autorizar con su usuario y clave.`); (document.getElementById('ov-u') as HTMLInputElement | null)?.focus(); setBusy(false); return }
    if (docType === 'factura' && isCL() && facturaFalta(customer, rutOk)) { toast(facturaFalta(customer, rutOk)); setBusy(false); return }
    if (docType === 'boleta' && isCL() && total >= BOLETA_RUT_CENTS && !(customer?.doc && rutOk(customer.doc))) { toast('Boleta sobre 135 UF: selecciona el cliente con su RUT'); setBusy(false); return }
    try { await onPaid(pays.map((p) => ({ method: p.method, method_id: p.method_id, label: p.label, amount_native: p.amount_native, reference: p.reference })), vcur, docType, (over || discAuth) && au.trim() ? { auth_username: au.trim().toLowerCase(), auth_password: ap } : undefined) }
    catch (e: any) { toast(e.message); setErr(e.message); setBusy(false) }
  }
  return <Modal title="Cobrar" onClose={busy ? () => {} : onClose}>
    {isCL() ? <div className="kpi hi"><small>Total a pagar</small><span className="num">{usd(total)}</span><em>{Number(co.iva) > 0 ? 'IVA incluido' : 'Total'}</em></div>
      : <div className="kpi hi"><small>Total a pagar</small><span className="num">{bs(total, co.rate)}</span><em>{usd(total)} · tasa BCV {num(co.rate)}{igtf ? ' · IGTF cobrado ' + usd(igtf) : ''}</em></div>}
    {fiscalOn && (isCL() ? <div className="doc-pick"><span className="sub">Documento</span><button className={'chip' + (docType === 'boleta' ? ' on' : '')} onClick={() => setDocType('boleta')}>Boleta</button><button className={'chip' + (docType === 'factura' ? ' on' : '')} onClick={() => setDocType('factura')}>Factura</button>
        {docType === 'factura' && facturaFalta(customer, rutOk) && <span className="note" style={{ color: 'var(--red)' }}>{facturaFalta(customer, rutOk)}</span>}
        {fiscalMissing(co).length > 0 && <span className="note" style={{ color: 'var(--red)' }}>La {docType} saldrá rechazada: al comercio le falta {fiscalMissing(co).join(', ')} (Configuración → Datos fiscales). La venta se registra igual.</span>}
        {docType === 'boleta' && total >= BOLETA_RUT_CENTS && !(customer?.doc && rutOk(customer.doc)) && <span className="note" style={{ color: 'var(--red)' }}>Boleta sobre 135 UF (unos {usd(BOLETA_RUT_CENTS)}): el SII exige el RUT del comprador. Selecciona o crea el cliente con su RUT.</span>}</div>
      : <p className="note" style={{ margin: 0 }}>Se emitirá <b>factura</b>{customer ? ' a ' + customer.name : ' a consumidor final'}.</p>)}
    <div className="pms">{list.map((x) => <button key={pmKey(x)} className={'pm' + (pmKey(x) === mid ? ' on' : '')} onClick={() => pickM(x)}>{x.name}</button>)}</div>
    {m === 'credito' && !customer && <p className="note" style={{ color: 'var(--red)' }}>Para vender a crédito selecciona un cliente en la venta.</p>}
    {discAuth && <div className="panel" style={{ margin: '8px 0', padding: 12 }}><b>Autorizar descuento sobre tu tope ({discAuth})</b>
      <div className="fgrid"><div className="field"><label htmlFor="ov-u">Usuario del supervisor o administrador</label><input id="ov-u" autoCapitalize="none" autoComplete="off" value={au} onChange={(e) => setAu(e.target.value)} /></div>
        <div className="field"><label htmlFor="ov-p">Su contraseña</label><input id="ov-p" type="password" autoComplete="new-password" value={ap} onChange={(e) => setAp(e.target.value)} /></div></div>
      <p className="note" style={{ margin: 0 }}>Un supervisor autoriza hasta su propio tope; por encima, el administrador. La autorización queda en el registro de actividad.</p></div>}
    {over && !boss && m === 'credito' && !discAuth && <div className="panel" style={{ margin: '8px 0', padding: 12 }}><b>Autorizar {overdue > 0 ? 'crédito con deuda vencida' : 'crédito sobre el límite'}</b>
      <div className="fgrid"><div className="field"><label htmlFor="ov-u">Usuario del supervisor o administrador</label><input id="ov-u" autoCapitalize="none" autoComplete="off" value={au} onChange={(e) => setAu(e.target.value)} /></div>
        <div className="field"><label htmlFor="ov-p">Su contraseña</label><input id="ov-p" type="password" autoComplete="new-password" value={ap} onChange={(e) => setAp(e.target.value)} /></div></div>
      <p className="note" style={{ margin: 0 }}>Escríbanlas y vuelve a presionar «Agregar pago». La autorización queda en el registro de actividad.</p></div>}
    {offline && <p className="pstat due">Sin conexión: la venta se guardará en el equipo y se enviará al volver internet. Las ventas a crédito no están disponibles.</p>}
    {fx && <p className="note">Pago en divisas: se suma el IGTF de {String(igtfPct(co)).replace('.', ',')}% sobre lo que se aplica a la cuenta (no sobre el vuelto).</p>}
    <div className="fgrid" style={{ alignItems: 'end' }}>
      <div className="field"><label htmlFor="pamt">Monto en {curWord(m)}{fx ? ' (incluye IGTF)' : ''}</label><input id="pamt" type="number" step={isCL() ? 1 : 0.01} min={0} inputMode={isCL() ? 'numeric' : 'decimal'} value={amt} onChange={(e) => setAmt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} /></div>
      {(sel.need_ref || ['pm', 'pos', 'zelle'].includes(m)) && <div className="field"><label htmlFor="pref">Referencia {!sel.need_ref ? '(opcional)' : m === 'pos' ? '(lote o aprobación)' : '(últimos 6 dígitos)'}</label><input id="pref" inputMode="numeric" maxLength={12} value={ref} onChange={(e) => setRef(e.target.value)} /></div>}
      <button className="btn" onClick={add} disabled={m === 'credito' && !customer}>Agregar pago</button>
    </div>
    <table><tbody>{pays.map((p, i) => <tr key={i}><td>{p.label || M[p.method].n}{p.reference && <><br /><span className="sub">Ref. {p.reference}</span></>}{p.igtf > 0 && <><br /><span className="sub">incluye IGTF {usd(p.igtf)}</span></>}</td>
      <td className="r"><b>{fmtNative(p.amount_native, p.method)}</b></td><td className="r"><button className="x" style={{ width: 30, height: 30, fontSize: 16 }} aria-label="Quitar pago" onClick={() => setPays(pays.filter((_, j) => j !== i))}>×</button></td></tr>)}
      {!pays.length && <tr><td className="empty">Puedes combinar varios métodos de pago.</td></tr>}</tbody></table>
    <div className={'pstat ' + (rem > 0 ? 'due' : 'okk')}>{rem > 0 ? (isCL() ? <>Falta <b>{usd(rem)}</b></> : <>Falta <b>{bs(rem, co.rate)}</b> · {usd(rem)}</>) : rem < 0 ? (isCL() ? <>Vuelto <b>{usd(-rem)}</b></> : <>Vuelto <b>{vcur === 'USD' ? usd(-rem) : bs(-rem, co.rate)}</b>
      <button className={'chip' + (vcur === 'USD' ? ' on' : '')} onClick={() => setVcur('USD')}>En $</button><button className={'chip' + (vcur === 'VES' ? ' on' : '')} onClick={() => setVcur('VES')}>En Bs</button></>) : 'Pago completo'}</div>
    {err && <p className="note" role="alert" id="pay-err" style={{ color: 'var(--red)' }}>{err}</p>}
    <button className="btn big" disabled={rem > 0 || busy} onClick={confirm}>{busy ? 'Registrando…' : 'Registrar venta'}</button>
  </Modal>
}
