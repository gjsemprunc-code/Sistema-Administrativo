import { useEffect, useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { can } from '../../lib/menus'
import { usd, num, fdate, ftime } from '../../lib/format'
import { pmName, fmtNative } from '../../lib/pos'
import { Modal, useLoad, Loading, useToast } from '../../ui/kit'
import { logoUrl } from '../../lib/logo'
import { isCL, cfg, grossOf, idFmt } from '../../lib/country'
import ReturnModal from './Return'
import NewCustomer from '../../ui/NewCustomer'
import FiscalFields from '../../ui/FiscalFields'
import { rutOk } from '../../lib/country'

async function loadSale(id: string) {
  const { data, error } = await sb.from('sales').select('*, sale_items(id,sale_id,product_id,name,qty,price,list_price,discount_pct,tax_rate), payments(*), customers(name,doc,phone,email,address,comuna,city,giro), credit_notes(number,total,fiscal_documents(*)), fiscal_documents(*), branches(name,is_main,address,comuna,city,phone,sii_code)').eq('id', id).single()
  if (error) throw new Error(error.message)
  return data as any
}

export default function Receipt({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast()
  const { data: s, error, reload } = useLoad(() => loadSale(saleId), [saleId]); const [ret, setRet] = useState(false); const [chg, setChg] = useState(false); const [mode, setMode] = useState<'carta' | 'ticket'>('carta'); const [wa, setWa] = useState<string | null>(null)
  if (!s) return <Modal title="Documento" onClose={onClose}><Loading error={error} /></Modal>
  // documento vigente de la venta; los reemplazados (anulados) y sus notas de crédito de anulación quedan en el historial
  const docs = ([...(s.fiscal_documents || [])] as FD[]).sort((a, b) => a.created_at.localeCompare(b.created_at))
  const fd = [...docs].reverse().find((d) => d.doc_type !== 'nota_credito' && d.status !== 'anulado'), hist = docs.filter((d) => d !== fd), cl = isCL()
  const today = new Date().toDateString(), sameMonth = new Date(s.created_at).getMonth() === new Date().getMonth() && new Date(s.created_at).getFullYear() === new Date().getFullYear()
  const canChange = !!co.fiscal_provider && !!fd && fd.status !== 'pendiente' && !(s.credit_notes || []).length && (fd.doc_type === 'boleta' || !s.customer_id) && sameMonth
    && (can(me, 'supervisa') || (s.user_id === me!.id && new Date(s.created_at).toDateString() === today))
  // venta hecha en otra sucursal: su dirección (y en Chile el código de sucursal del SII) bajo la casa matriz
  const b = s.branches && !s.branches.is_main ? s.branches : null
  const brLine = b ? `Sucursal ${b.name}: ${[b.address, b.comuna, b.city, b.phone].filter(Boolean).join(', ') || '—'}${cl && b.sii_code ? ' · Cód. SII ' + b.sii_code : ''}` : null
  const docTitle = fd ? (fd.doc_type === 'boleta' ? 'BOLETA ELECTRÓNICA' : cl ? 'FACTURA ELECTRÓNICA' : 'FACTURA') : cl ? 'COMPROBANTE DE VENTA' : 'NOTA DE ENTREGA'
  const r = Number(s.rate), B = (c: number) => (cl ? usd(c) : 'Bs ' + num(c / 100 * r)), grand = Number(s.total) + Number(s.igtf)
  const G = (i: any, n: number) => grossOf(n, Number(i.tax_rate) > 0, Number(i.tax_rate))   // Chile: precio con IVA
  const Ref = (c: number) => (cl ? null : <td className="r">{usd(c)}</td>)
  const ivaP = (s.sale_items.find((i: any) => Number(i.tax_rate) > 0) || { tax_rate: co.iva }).tax_rate
  const k = s.customers; const seller = s.user_id === me!.id ? me!.name : ''
  const items = s.sale_items as any[], pays = s.payments as any[]
  const row = (a: string, b: string) => <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span>{a}</span><span>{b}</span></span>
  const print = () => { try { window.print() } catch { toast('La impresión no está disponible') } }
  const docLine = fd ? `${docTitle.charAt(0) + docTitle.slice(1).toLowerCase()}${fd.folio ? ' Nº ' + fd.folio : ''}${fd.control_number ? ' · Nº de control ' + fd.control_number : ''}${fd.provider !== 'simulador' && fd.provider !== 'simulador_caida' ? '' : ' (prueba, sin validez tributaria)'}` : `${cl ? 'Comprobante de venta' : 'Nota de entrega'} ${s.number}`
  const pdf = (fd?.response as any)?.pdf_url as string | undefined
  const qrText = () => [fd?.provider?.startsWith('simulador') ? 'SIMULADO' : 'DTE', cfg().idShort + ':' + co.rif, 'TIPO:' + (fd?.doc_type || ''), fd?.folio ? 'FOLIO:' + fd.folio : '', fd?.control_number ? 'CONTROL:' + fd.control_number : '', 'FECHA:' + new Date(s.created_at).toISOString().slice(0, 10), 'TOTAL:' + Math.round(grand / 100)].filter(Boolean).join('|')
  const waText = () => `${co.name}\n${docLine} · ${fdate(s.created_at)}\n` + items.map((i) => `${Number(i.qty)} x ${i.name}: ${usd(G(i, i.price * i.qty))}`).join('\n') + (cl ? `\nTotal: ${usd(grand)}` : `\nTotal: ${B(grand)} (ref. ${usd(grand)}, tasa ${num(r)})`) + (pdf ? `\nDocumento: ${pdf}` : '') + (co.receipt_footer ? `\n${co.receipt_footer}` : '')
  const waLink = (phone: string) => { const d = phone.replace(/\D/g, ''); const pp = cfg().phonePrefix, ph = d.startsWith(pp) ? d : pp + d.replace(/^0/, ''); return `https://wa.me/${ph}?text=${encodeURIComponent(waText())}` }

  return <Modal title={'Documento ' + s.number} onClose={onClose} wide={mode === 'carta'}>
    {fd && <FiscalStatus fd={fd} admin={can(me, 'supervisa')} onChange={reload} />}
    {hist.length > 0 && <div className="fiscal-hist" id="fhist"><b>Historial de documentos de esta venta</b>{hist.map((d) => d.doc_type === 'nota_credito'
      ? (d.status === 'aceptado' ? <span key={d.id}>Nota de crédito{d.folio ? ' folio ' + d.folio : ''}{d.control_number ? ' · control ' + d.control_number : ''}: anula {(() => { const o = docs.find((x) => x.id === d.voids); return o ? docName(o) : 'el documento original' })()} · {fdate(d.created_at)}</span>
        : <FiscalStatus key={d.id} fd={d} label="de anulación" admin={can(me, 'supervisa')} onChange={reload} />)
      : <span key={d.id}>{docName(d)} · anulada{d.reason ? ' · ' + d.reason : ''}</span>)}</div>}
    {(s.credit_notes || []).map((n: any) => { const nf = (n.fiscal_documents || [])[0] as FD | undefined
      return nf ? <FiscalStatus key={nf.id} fd={nf} label={n.number} admin={can(me, 'supervisa')} onChange={reload} /> : null })}
    {mode === 'ticket' ? <div className="inv-doc ticket">
      <div style={{ textAlign: 'center' }}>{co.logo_path && <img className="doc-logo" onError={(e) => { e.currentTarget.style.display = 'none' }} src={logoUrl(co.logo_path)} alt="" />}<b>{co.name}</b><br />{cfg().idShort} {idFmt(co.rif)}<br />{co.address}{brLine && <><br />{brLine}</>}</div><hr />
      {docTitle} {fd?.folio ? 'Folio Nº ' + fd.folio : s.number}<br />{fd && <>Venta {s.number}{fd.control_number ? ' · Control ' + fd.control_number : ''}<br /></>}{fd?.replaces && fd.issued_at ? <>Emitida {fdate(fd.issued_at)} {ftime(fd.issued_at)} · venta del {fdate(s.created_at)}</> : <>{fdate(s.created_at)} {ftime(s.created_at)}</>}<br />Cliente: {k ? `${k.name} ${idFmt(k.doc)}` : fd ? 'Consumidor final' : 'Cliente general'}{seller && <><br />Cajero: {seller}</>}<hr />
      {items.map((i) => <div key={i.id}>{Number(i.qty)} x {i.name}{Number(i.tax_rate) || !Number(co.iva) ? '' : ' (E)'}{row(B(G(i, i.price)) + (Number(i.discount_pct) ? ` (-${Number(i.discount_pct)}%)` : ''), B(G(i, i.price * i.qty)))}</div>)}<hr />
      {row(cl ? 'Neto' : 'Subtotal', B(s.subtotal))}{Number(s.discount) > 0 && row('Ahorro', B(s.discount))}{(Number(s.iva) > 0 || Number(co.iva) > 0) && row(`IVA ${Number(ivaP)}%`, B(s.iva))}{Number(s.igtf) > 0 && row('IGTF', B(s.igtf))}
      <b>{row('TOTAL', B(grand))}</b>{!cl && <>Ref. {usd(grand)} · tasa {num(r)}</>}<hr />
      {pays.map((p) => <div key={p.id}>{pmName(p.method_id, p.method)} {fmtNative(Number(p.amount_native), p.method)}{p.reference ? ' ref ' + p.reference : ''}</div>)}
      {Number(s.change_amount) > 0 && <div>Vuelto {s.change_currency === 'USD' ? usd(s.change_amount) : B(s.change_amount)}</div>}
      {fd?.status === 'aceptado' && <><hr /><Timbre fd={fd} cl={cl} code={qrText()} small /></>}
      {co.receipt_footer && <><hr /><div style={{ textAlign: 'center' }}>{co.receipt_footer}</div></>}<div style={{ textAlign: 'center', fontSize: 10, marginTop: 4 }}>{fd ? (fd.provider.startsWith('simulador') ? 'SIMULACIÓN · sin validez tributaria' : '') : cl ? 'Documento no tributario' : 'Documento no fiscal'}</div>
    </div> : <div className="inv-doc">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}><div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>{co.logo_path && <img className="doc-logo" onError={(e) => { e.currentTarget.style.display = 'none' }} src={logoUrl(co.logo_path)} alt="" />}<div><h2>{co.name}</h2>{fd && co.legal_name && co.legal_name !== co.name && <div><b>{co.legal_name}</b></div>}<div>{cfg().idShort} {idFmt(co.rif)}{fd && co.giro ? <><br />Giro: {co.giro}</> : null}{fd && co.activity_code ? <> · Act. {co.activity_code}</> : null}<br />{[co.address, fd ? co.comuna : null, fd ? co.city : null, co.phone].filter(Boolean).join(' · ')}{brLine && <><br />{brLine}</>}</div></div></div>
        <div style={{ textAlign: 'right' }}><b>{docTitle}</b><br />{fd?.folio ? <>Folio Nº {fd.folio}<br /></> : null}{fd?.control_number ? <>Nº de control: {fd.control_number}<br /></> : !cl && !fd ? <>Nº de control: <i>asignado por la imprenta digital</i><br /></> : null}{fd ? 'Venta ' : 'Nº '}{s.number}{fd?.replaces && fd.issued_at ? <> del {fdate(s.created_at)}<br />Emitida {fdate(fd.issued_at)} {ftime(fd.issued_at)}</> : <><br />{fdate(s.created_at)} {ftime(s.created_at)}</>}</div></div>
      {fd?.doc_type === 'factura' && k ? <div className="doc-receptor"><b>Señor(es):</b> {k.name}<br />{cfg().idShort}: {idFmt(k.doc) || '—'}{k.giro ? <> · Giro: {k.giro}</> : null}<br />{[k.address, k.comuna, k.city].filter(Boolean).join(', ') || '—'}</div> : null}
      <p style={{ margin: '12px 0' }}>Cliente: <b>{k ? k.name : fd ? 'Consumidor final' : 'Cliente general'}</b>{k?.doc && ' · ' + idFmt(k.doc)}<br />{seller && <>Atendido por: {seller} · </>}Lista: {co.price_lists.find((l) => l.key === s.price_list)?.name || 'Detal'}{!cl && <> · Tasa BCV: {num(r)}</>}</p>
      <table><thead><tr><th>Cant.</th><th>Descripción</th>{cl ? <><th className="r">Precio</th><th className="r">Total</th></> : <><th className="r">Precio Bs</th><th className="r">Total Bs</th><th className="r">Ref. $</th></>}</tr></thead><tbody>
        {items.map((i) => <tr key={i.id}><td>{Number(i.qty)}</td><td>{i.name}{Number(i.tax_rate) || !Number(co.iva) ? '' : ' (E)'}{Number(i.discount_pct) > 0 && <span style={{ fontSize: 11 }}> (desc. {Number(i.discount_pct)}%)</span>}</td><td className="r">{B(G(i, i.price))}</td><td className="r">{B(G(i, i.price * i.qty))}</td>{Ref(i.price * i.qty)}</tr>)}</tbody></table>
      <table style={{ marginTop: 8 }}><tbody>
        {Number(s.discount) > 0 && <tr><td>Descuento aplicado</td><td className="r">−{B(s.discount)}</td>{!cl && <td className="r">−{usd(s.discount)}</td>}</tr>}
        <tr><td>{cl ? 'Neto' : 'Subtotal'}</td><td className="r">{B(s.subtotal)}</td>{Ref(s.subtotal)}</tr>{(Number(s.iva) > 0 || Number(co.iva) > 0) && <tr><td>IVA {Number(ivaP)}%</td><td className="r">{B(s.iva)}</td>{Ref(s.iva)}</tr>}
        {Number(s.igtf) > 0 && <tr><td>IGTF (pago en divisas)</td><td className="r">{B(s.igtf)}</td>{Ref(s.igtf)}</tr>}
        <tr><td><b>Total a pagar</b></td><td className="r"><b>{B(grand)}</b></td>{!cl && <td className="r"><b>{usd(grand)}</b></td>}</tr>
        {pays.map((p) => <tr key={p.id}><td>Pago: {pmName(p.method_id, p.method)}{p.reference && ' · ref. ' + p.reference}</td><td className="r" colSpan={cl ? 1 : 2}>{fmtNative(Number(p.amount_native), p.method)}</td></tr>)}
        {Number(s.change_amount) > 0 && <tr><td>Vuelto</td><td className="r" colSpan={cl ? 1 : 2}>{s.change_currency === 'USD' ? usd(s.change_amount) : B(s.change_amount)}</td></tr>}</tbody></table>
      {s.credit_notes?.length > 0 && <p style={{ margin: '10px 0 0' }}><b>Notas de crédito:</b> {s.credit_notes.map((n: any) => `${n.number} (${usd(n.total)})`).join(', ')}</p>}
      {fd?.status === 'aceptado' && <Timbre fd={fd} cl={cl} code={qrText()} />}
      {co.receipt_footer && <p style={{ margin: '10px 0 0', textAlign: 'center' }}>{co.receipt_footer}</p>}
      <p style={{ fontSize: 11, margin: '10px 0 0' }}>{Number(co.iva) > 0 ? '(E) Exento de IVA. ' : 'Comercio no contribuyente de IVA. '}{fd ? (cl ? 'Precios con IVA incluido. ' : 'Montos en bolívares a la tasa BCV del día de la operación. ') + (fd.provider.startsWith('simulador') ? 'Documento emitido en MODO DE PRUEBA: sin validez tributaria.' : 'Documento tributario electrónico.') : cl ? 'Precios con IVA incluido. Documento no tributario: la boleta electrónica la emite el proveedor autorizado por el SII.' : 'Montos en bolívares a la tasa BCV del día de la operación; el equivalente en dólares es referencial. Documento no fiscal: la factura fiscal la emite la imprenta digital autorizada.'}</p>
    </div>}
    <div className="tools"><button className="btn" onClick={print}>Imprimir</button><button className="btn ghost" onClick={() => setMode(mode === 'ticket' ? 'carta' : 'ticket')}>{mode === 'ticket' ? 'Formato carta' : 'Ticket 80 mm'}</button>
      <button className="btn ghost" onClick={() => setWa(k?.phone || '')}>Enviar por WhatsApp</button><a className="btn ghost" style={{ display: 'inline-grid', placeItems: 'center', textDecoration: 'none' }} href={`mailto:${encodeURIComponent(k?.email || '')}?subject=${encodeURIComponent(docLine + ' · ' + co.name)}&body=${encodeURIComponent(waText())}`}>Enviar por correo</a>{canChange && <button className="btn ghost" id="chg" onClick={() => setChg(true)}>Cambiar a factura</button>}{s.status !== 'devuelta' && <button className="btn ghost" onClick={() => setRet(true)}>{me!.role === 'admin' ? 'Devolución o nota de crédito' : 'Devolución (autoriza el administrador)'}</button>}<button className="btn ghost" onClick={onClose}>Cerrar</button></div>
    {wa !== null && <div className="panel" style={{ background: 'var(--zone)', border: 0 }}><div className="fgrid" style={{ alignItems: 'end' }}>
      <div className="field"><label htmlFor="wa-p">Teléfono del cliente</label><input id="wa-p" type="tel" value={wa} onChange={(e) => setWa(e.target.value)} placeholder="0412-555-0000" /></div>
      {wa.replace(/\D/g, '').length >= (cfg().phonePrefix === '56' ? 9 : 10) ? <a className="btn" style={{ display: 'inline-grid', placeItems: 'center', textDecoration: 'none', background: '#128c4a' }} href={waLink(wa)} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>
        : <span className="note">Escribe un teléfono válido</span>}</div></div>}
    {chg && fd && <ChangeFactura sale={s} fd={fd} onClose={() => setChg(false)} onDone={() => { setChg(false); reload() }} />}
    {ret && <ReturnModal sale={s} onClose={() => setRet(false)} onDone={(n) => { setRet(false); reload(); toast('Nota de crédito ' + n + ' emitida') }} />}
  </Modal>
}

type FD = { id: string; doc_type: 'boleta' | 'factura' | 'nota_credito'; status: 'pendiente' | 'aceptado' | 'rechazado' | 'anulado'; provider: string; folio: number | null; control_number: string | null; error: string | null; response?: any
  created_at: string; issued_at?: string | null; voids?: string | null; replaces?: string | null; reason?: string | null; pdf_url?: string | null; environment?: string | null }
/** Sin validez tributaria: el simulador o el ambiente de certificación del proveedor real. */
const testDoc = (d: FD) => d.provider.startsWith('simulador') || d.environment === 'certificacion'
const docName = (d: FD) => (d.doc_type === 'boleta' ? 'Boleta' : d.doc_type === 'factura' ? 'Factura' : 'Nota de crédito') + (d.folio ? ' folio ' + d.folio : '') + (d.control_number ? ' (control ' + d.control_number + ')' : '')

/** Cambiar a factura: anula el documento vigente con una nota de crédito fiscal y emite una factura a nombre del cliente.
 *  La venta no cambia (inventario, caja y pagos). Si al cliente le faltan datos para la factura, se completan aquí. */
function ChangeFactura({ sale, fd, onClose, onDone }: { sale: any; fd: FD; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const cl = isCL()
  const { data: list } = useLoad(async () => sale.customer_id ? [] : ((await sb.from('customers').select('id,name,doc,phone,price_list,credit_limit,address,comuna,city,email,giro').order('name')).data || []) as any[], [sale.id])
  const [k, setK] = useState<any>(sale.customer_id ? { id: sale.customer_id, ...sale.customers } : null); const [q, setQ] = useState(''); const [nk, setNk] = useState<string | null>(null)
  const [fill, setFill] = useState({ doc: '', giro: '', address: '', comuna: '', city: '', email: '' }); const [busy, setBusy] = useState(false); const [err, setErr] = useState('')
  const t = q.trim().toLowerCase(), d = t.replace(/\W/g, '')
  const match = t ? (list || []).filter((c) => c.name.toLowerCase().includes(t) || (!!d && (c.doc || '').replace(/\W/g, '').toLowerCase().includes(d))).slice(0, 8) : []
  // lo que le falta al cliente para la factura (solo se completan campos vacíos)
  const needDoc = !!k && !(k.doc || '').trim(), needGiro = cl && !!k && !(k.giro || '').trim(), needAddr = cl && !!k && !(k.address || '').trim()
  const docBad = cl && !!k && !!(k.doc || '').trim() && !rutOk(k.doc)
  const confirm = async () => {
    if (!navigator.onLine) return setErr('Necesitas conexión a internet para emitir los documentos')
    if (!k) return setErr('Selecciona el cliente que pide la factura')
    if (docBad) return setErr('El RUT del cliente no es válido: corrígelo en Clientes')
    const f = { doc: needDoc ? fill.doc.trim() : '', giro: needGiro ? fill.giro.trim() : '', address: needAddr ? fill.address.trim() : '', comuna: needAddr ? fill.comuna.trim() : '', city: needAddr ? fill.city.trim() : '' }
    if (needDoc && !f.doc) return setErr('Escribe ' + (cl ? 'el RUT' : 'la cédula o RIF') + ' del cliente')
    if (needDoc && cl && !rutOk(f.doc)) return setErr('El RUT no es válido: revisa el dígito verificador')
    if (needGiro && !f.giro) return setErr('Escribe el giro del cliente'); if (needAddr && !f.address) return setErr('Escribe la dirección del cliente')
    setBusy(true); setErr('')
    try { const r = await rpc<any>('change_to_factura', { p_sale: sale.id, p_customer: k.id, p_fill: Object.fromEntries(Object.entries({ ...f, doc: f.doc ? idFmt(f.doc) : '' }).filter(([, v]) => v)) })
      const fa = r.factura
      toast(fa.status === 'aceptado' ? `Factura${fa.folio ? ' ' + fa.folio : ''} emitida a ${k.name}` : fa.status === 'rechazado' ? 'La factura fue rechazada: ' + fa.error : 'Factura en proceso de emisión')
      onDone() } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  const was = fd.doc_type === 'boleta' ? 'la boleta' : 'la factura a consumidor final'
  return <Modal title={'Cambiar a factura · venta ' + sale.number} onClose={onClose}>
    <p className="note" style={{ marginTop: 0 }}>{fd.status === 'aceptado' ? <>Se emitirá una <b>nota de crédito</b> que anula {was}{fd.folio ? ' folio ' + fd.folio : ''} y una <b>factura nueva</b> a nombre del cliente, </> : <>El documento original fue rechazado: se emitirá directamente la <b>factura</b>, </>}con los mismos productos, montos e IVA. La venta no cambia: inventario, caja y pagos quedan igual.</p>
    {sale.customer_id ? <div className="cred" style={{ padding: '10px 12px' }}><b>{k.name}</b><br /><span className="sub">{idFmt(k.doc) || 'Sin ' + cfg().idShort} · la venta es de este cliente</span></div>
      : k ? <div className="cred" style={{ padding: '10px 12px' }}><div className="mh"><b>{k.name}</b><button className="x" style={{ width: 28, height: 28, fontSize: 15 }} onClick={() => setK(null)} aria-label="Quitar cliente">×</button></div><span className="sub">{idFmt(k.doc) || 'Sin ' + cfg().idShort}</span></div>
      : <div className="field"><label htmlFor="cfq" style={{ display: 'flex', justifyContent: 'space-between' }}>Cliente que pide la factura <button type="button" className="link" style={{ padding: 0, fontSize: 12.5 }} onClick={() => setNk(q.trim())}>+ Nuevo cliente</button></label>
        <input id="cfq" placeholder={cfg().idLabel + ' o nombre'} autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
        {t && <div className="blist" style={{ marginTop: 6 }}>{match.map((c) => <button key={c.id} className="btn ghost sm" style={{ justifyContent: 'flex-start', textAlign: 'left' }} onClick={() => { setK(c); setQ('') }}>{c.name} · {c.doc || 'sin ' + cfg().idShort}</button>)}
          {!match.length && t.length >= 3 && <button className="btn ghost sm" onClick={() => setNk(q.trim())}>Crear cliente «{q.trim()}»</button>}</div>}</div>}
    {(needDoc || needGiro || needAddr) && <div className="panel" id="cf-fill" style={{ background: 'var(--zone)', border: 0, marginTop: 10 }}><b>Faltan datos del cliente para la factura</b><div className="fgrid" style={{ marginTop: 8 }}>
      {needDoc && <div className="field"><label htmlFor="cf-doc">{cfg().idLabel}</label><input id="cf-doc" maxLength={20} placeholder={cfg().idPlaceholder} value={fill.doc} onChange={(e) => setFill({ ...fill, doc: e.target.value })} /></div>}
      {(needGiro || needAddr) && <FiscalFields f={{ address: fill.address, comuna: fill.comuna, city: fill.city, email: fill.email, giro: fill.giro }} set={(x) => setFill({ ...fill, ...x })} prefix="cf" />}</div></div>}
    {docBad && <p className="note" style={{ color: 'var(--red)' }}>El RUT del cliente no es válido: corrígelo en Clientes antes de facturar.</p>}
    {err && <p className="note" style={{ color: 'var(--red)' }} role="alert" id="cf-err">{err}</p>}
    <button className="btn big" id="cf-ok" disabled={busy || !k} onClick={confirm}>{busy ? 'Emitiendo…' : fd.status === 'aceptado' ? 'Emitir nota de crédito y factura' : 'Emitir factura'}</button>
    {nk !== null && <NewCustomer doc={nk} label="Guardar y facturar a este cliente" onClose={() => setNk(null)} onDone={(c) => { setNk(null); setK(c) }} />}
  </Modal>
}

/** Estado del documento fiscal de la venta: emitiendo, aceptado (modo prueba o real) o rechazado con reintento. */
function FiscalStatus({ fd, admin, onChange, label }: { fd: FD; admin: boolean; onChange: () => void; label?: string }) {
  const toast = useToast(); const [busy, setBusy] = useState(false)
  const run = async (fn: string) => { setBusy(true); try { const r = await rpc(fn, { p_doc: fd.id }); toast(r.status === 'aceptado' ? 'Documento aceptado' : r.status === 'rechazado' ? 'Rechazado: ' + r.error : 'Documento en proceso'); onChange() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  const name = (fd.doc_type === 'boleta' ? 'Boleta' : fd.doc_type === 'factura' ? 'Factura' : 'Nota de crédito') + (label ? ' ' + label : '')
  // proveedor real: la respuesta llega en segundos; se consulta cada 4 s durante 3 minutos (después sigue la tarea programada)
  const real = !fd.provider.startsWith('simulador')
  useEffect(() => {
    if (fd.status !== 'pendiente' || !real) return
    let n = 0, live = true
    const t = setInterval(async () => {
      if (++n > 45) return clearInterval(t)
      try { const r = await rpc<any>('fiscal_check', { p_doc: fd.id }); if (live && (r.status !== 'pendiente' || r.error !== fd.error)) { clearInterval(t); onChange() } } catch { /* sin conexión: se intenta de nuevo */ }
    }, 4000)
    return () => { live = false; clearInterval(t) } // eslint-disable-next-line
  }, [fd.id, fd.status, fd.error, real])
  return <div className={'fiscal-st ' + fd.status}>
    {fd.status === 'aceptado' && <span><b>{name} emitida</b>{fd.folio ? ' · folio ' + fd.folio : ''}{fd.control_number ? ' · control ' + fd.control_number : ''}</span>}
    {fd.status === 'pendiente' && <span><b>Emitiendo {name.toLowerCase()}…</b> {fd.error ? fd.error : 'Si no hay conexión con el proveedor, se reintenta sola.'}</span>}
    {fd.status === 'rechazado' && <span><b>{name} rechazada:</b> {fd.error}</span>}
    {fd.provider.startsWith('simulador') ? <span className="fiscal-sim">SIMULACIÓN · sin validez tributaria</span>
      : fd.environment === 'certificacion' && <span className="fiscal-sim">AMBIENTE DE CERTIFICACIÓN · sin validez tributaria</span>}
    {fd.status === 'aceptado' && fd.pdf_url?.startsWith('https://') && <a className="btn sm ghost" id="fd-pdf" href={fd.pdf_url} target="_blank" rel="noopener noreferrer">Ver documento oficial</a>}
    {fd.status === 'pendiente' && <button className="btn sm ghost" disabled={busy} onClick={() => run('fiscal_send')}>Reintentar ahora</button>}
    {fd.status === 'rechazado' && admin && <button className="btn sm" disabled={busy} onClick={() => run('fiscal_retry')}>Reintentar</button>}
  </div>
}

/** Timbre del documento: en Chile el timbre electrónico del SII; en Venezuela el QR y el número de control de la imprenta digital.
 *  El proveedor real devolverá su imagen (response.timbre_img); mientras tanto se genera un QR con los datos del documento. */
function Timbre({ fd, cl, code, small }: { fd: FD; cl: boolean; code: string; small?: boolean }) {
  const real = fd.response?.timbre_img as string | undefined
  const [img, setImg] = useState<string>(real || '')
  useEffect(() => { if (real) return; let live = true; import('qrcode').then((q) => q.toDataURL(code, { margin: 1, width: 220 })).then((u) => live && setImg(u)).catch(() => {}); return () => { live = false } }, [code, real])
  const sim = testDoc(fd)
  return <div className={'timbre' + (small ? ' sm' : '')}>
    {img ? <img src={img} alt={cl ? 'Timbre electrónico' : 'Código QR del documento'} /> : <div className="timbre-ph" />}
    <div>{cl ? <><b>Timbre electrónico SII</b><br />{sim ? (fd.provider.startsWith('simulador') ? 'TIMBRE SIMULADO' : 'CERTIFICACIÓN') + ' · sin validez tributaria' : 'Verifique documento en sii.cl'}</>
      : <><b>Factura digital</b>{fd.control_number ? <><br />Nº de control {fd.control_number}</> : null}<br />{sim ? (fd.provider.startsWith('simulador') ? 'QR SIMULADO' : 'CERTIFICACIÓN') + ' · sin validez tributaria' : 'Emitida por imprenta digital autorizada'}</>}</div>
  </div>
}
