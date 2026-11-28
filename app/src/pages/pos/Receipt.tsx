import { useState } from 'react'
import { sb } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { usd, num, fdate, ftime } from '../../lib/format'
import { M, fmtNative, type Method } from '../../lib/pos'
import { Modal, useLoad, Loading, useToast } from '../../ui/kit'
import { logoUrl } from '../../lib/logo'
import ReturnModal from './Return'

async function loadSale(id: string) {
  const { data, error } = await sb.from('sales').select('*, sale_items(*), payments(*), customers(name,doc,phone), credit_notes(number,total)').eq('id', id).single()
  if (error) throw new Error(error.message)
  return data as any
}

export default function Receipt({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast()
  const { data: s, error, reload } = useLoad(() => loadSale(saleId), [saleId]); const [ret, setRet] = useState(false); const [mode, setMode] = useState<'carta' | 'ticket'>('carta'); const [wa, setWa] = useState<string | null>(null)
  if (!s) return <Modal title="Documento" onClose={onClose}><Loading error={error} /></Modal>
  const r = Number(s.rate), B = (c: number) => 'Bs ' + num(c / 100 * r), grand = Number(s.total) + Number(s.igtf)
  const ivaP = (s.sale_items.find((i: any) => Number(i.tax_rate) > 0) || { tax_rate: co.iva }).tax_rate
  const k = s.customers; const seller = s.user_id === me!.id ? me!.name : ''
  const items = s.sale_items as any[], pays = s.payments as any[]
  const row = (a: string, b: string) => <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span>{a}</span><span>{b}</span></span>
  const print = () => { try { window.print() } catch { toast('La impresión no está disponible') } }
  const waText = () => `${co.name}\nNota de entrega ${s.number} · ${fdate(s.created_at)}\n` + items.map((i) => `${Number(i.qty)} x ${i.name}: ${usd(i.price * i.qty)}`).join('\n') + `\nTotal: ${B(grand)} (ref. ${usd(grand)}, tasa ${num(r)})` + (co.receipt_footer ? `\n${co.receipt_footer}` : '')
  const waLink = (phone: string) => { const d = phone.replace(/\D/g, ''); const ph = d.startsWith('58') ? d : '58' + d.replace(/^0/, ''); return `https://wa.me/${ph}?text=${encodeURIComponent(waText())}` }

  return <Modal title={'Documento ' + s.number} onClose={onClose} wide={mode === 'carta'}>
    {mode === 'ticket' ? <div className="inv-doc ticket">
      <div style={{ textAlign: 'center' }}>{co.logo_path && <img className="doc-logo" onError={(e) => { e.currentTarget.style.display = 'none' }} src={logoUrl(co.logo_path)} alt="" />}<b>{co.name}</b><br />RIF {co.rif}<br />{co.address}</div><hr />
      NOTA DE ENTREGA {s.number}<br />{fdate(s.created_at)} {ftime(s.created_at)}<br />Cliente: {k ? `${k.name} ${k.doc || ''}` : 'Cliente general'}{seller && <><br />Cajero: {seller}</>}<hr />
      {items.map((i) => <div key={i.id}>{Number(i.qty)} x {i.name}{Number(i.tax_rate) || !Number(co.iva) ? '' : ' (E)'}{row(B(i.price) + (Number(i.discount_pct) ? ` (-${Number(i.discount_pct)}%)` : ''), B(i.price * i.qty))}</div>)}<hr />
      {row('Subtotal', B(s.subtotal))}{Number(s.discount) > 0 && row('Ahorro', B(s.discount))}{(Number(s.iva) > 0 || Number(co.iva) > 0) && row(`IVA ${Number(ivaP)}%`, B(s.iva))}{Number(s.igtf) > 0 && row('IGTF 3%', B(s.igtf))}
      <b>{row('TOTAL', B(grand))}</b>Ref. {usd(grand)} · tasa {num(r)}<hr />
      {pays.map((p) => <div key={p.id}>{M[p.method as Method].n} {fmtNative(Number(p.amount_native), p.method)}{p.reference ? ' ref ' + p.reference : ''}</div>)}
      {Number(s.change_amount) > 0 && <div>Vuelto {s.change_currency === 'USD' ? usd(s.change_amount) : B(s.change_amount)}</div>}
      {co.receipt_footer && <><hr /><div style={{ textAlign: 'center' }}>{co.receipt_footer}</div></>}<div style={{ textAlign: 'center', fontSize: 10, marginTop: 4 }}>Documento no fiscal</div>
    </div> : <div className="inv-doc">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}><div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>{co.logo_path && <img className="doc-logo" onError={(e) => { e.currentTarget.style.display = 'none' }} src={logoUrl(co.logo_path)} alt="" />}<div><h2>{co.name}</h2><div>RIF {co.rif}<br />{co.address} {co.phone}</div></div></div>
        <div style={{ textAlign: 'right' }}><b>NOTA DE ENTREGA</b><br />Nº {s.number}<br />Nº de control: <i>asignado por la imprenta digital</i><br />{fdate(s.created_at)} {ftime(s.created_at)}</div></div>
      <p style={{ margin: '12px 0' }}>Cliente: <b>{k ? k.name : 'Cliente general'}</b>{k?.doc && ' · ' + k.doc}<br />{seller && <>Atendido por: {seller} · </>}Lista: {co.price_lists.find((l) => l.key === s.price_list)?.name || 'Detal'} · Tasa BCV: {num(r)}</p>
      <table><thead><tr><th>Cant.</th><th>Descripción</th><th className="r">Precio Bs</th><th className="r">Total Bs</th><th className="r">Ref. $</th></tr></thead><tbody>
        {items.map((i) => <tr key={i.id}><td>{Number(i.qty)}</td><td>{i.name}{Number(i.tax_rate) || !Number(co.iva) ? '' : ' (E)'}{Number(i.discount_pct) > 0 && <span style={{ fontSize: 11 }}> (desc. {Number(i.discount_pct)}%)</span>}</td><td className="r">{B(i.price)}</td><td className="r">{B(i.price * i.qty)}</td><td className="r">{usd(i.price * i.qty)}</td></tr>)}</tbody></table>
      <table style={{ marginTop: 8 }}><tbody>
        {Number(s.discount) > 0 && <tr><td>Descuento aplicado</td><td className="r">−{B(s.discount)}</td><td className="r">−{usd(s.discount)}</td></tr>}
        <tr><td>Subtotal</td><td className="r">{B(s.subtotal)}</td><td className="r">{usd(s.subtotal)}</td></tr>{(Number(s.iva) > 0 || Number(co.iva) > 0) && <tr><td>IVA {Number(ivaP)}%</td><td className="r">{B(s.iva)}</td><td className="r">{usd(s.iva)}</td></tr>}
        {Number(s.igtf) > 0 && <tr><td>IGTF 3% (pago en divisas)</td><td className="r">{B(s.igtf)}</td><td className="r">{usd(s.igtf)}</td></tr>}
        <tr><td><b>Total a pagar</b></td><td className="r"><b>{B(grand)}</b></td><td className="r"><b>{usd(grand)}</b></td></tr>
        {pays.map((p) => <tr key={p.id}><td>Pago: {M[p.method as Method].n}{p.reference && ' · ref. ' + p.reference}</td><td className="r" colSpan={2}>{fmtNative(Number(p.amount_native), p.method)}</td></tr>)}
        {Number(s.change_amount) > 0 && <tr><td>Vuelto</td><td className="r" colSpan={2}>{s.change_currency === 'USD' ? usd(s.change_amount) : B(s.change_amount)}</td></tr>}</tbody></table>
      {s.credit_notes?.length > 0 && <p style={{ margin: '10px 0 0' }}><b>Notas de crédito:</b> {s.credit_notes.map((n: any) => `${n.number} (${usd(n.total)})`).join(', ')}</p>}
      {co.receipt_footer && <p style={{ margin: '10px 0 0', textAlign: 'center' }}>{co.receipt_footer}</p>}
      <p style={{ fontSize: 11, margin: '10px 0 0' }}>{Number(co.iva) > 0 ? '(E) Exento de IVA. ' : 'Comercio no contribuyente de IVA. '}Montos en bolívares a la tasa BCV del día de la operación; el equivalente en dólares es referencial. Documento no fiscal: la factura fiscal la emite la imprenta digital autorizada.</p>
    </div>}
    <div className="tools"><button className="btn" onClick={print}>Imprimir</button><button className="btn ghost" onClick={() => setMode(mode === 'ticket' ? 'carta' : 'ticket')}>{mode === 'ticket' ? 'Formato carta' : 'Ticket 80 mm'}</button>
      <button className="btn ghost" onClick={() => setWa(k?.phone || '')}>Enviar por WhatsApp</button>{s.status !== 'devuelta' && <button className="btn ghost" onClick={() => setRet(true)}>{me!.role === 'admin' ? 'Devolución o nota de crédito' : 'Devolución (autoriza el administrador)'}</button>}<button className="btn ghost" onClick={onClose}>Cerrar</button></div>
    {wa !== null && <div className="panel" style={{ background: 'var(--zone)', border: 0 }}><div className="fgrid" style={{ alignItems: 'end' }}>
      <div className="field"><label htmlFor="wa-p">Teléfono del cliente</label><input id="wa-p" type="tel" value={wa} onChange={(e) => setWa(e.target.value)} placeholder="0412-555-0000" /></div>
      {wa.replace(/\D/g, '').length >= 10 ? <a className="btn" style={{ display: 'inline-grid', placeItems: 'center', textDecoration: 'none', background: '#128c4a' }} href={waLink(wa)} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>
        : <span className="note">Escribe un teléfono válido</span>}</div></div>}
    {ret && <ReturnModal sale={s} onClose={() => setRet(false)} onDone={(n) => { setRet(false); reload(); toast('Nota de crédito ' + n + ' emitida') }} />}
  </Modal>
}
