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

async function loadSale(id: string) {
  const { data, error } = await sb.from('sales').select('*, sale_items(id,sale_id,product_id,name,qty,price,list_price,discount_pct,tax_rate), payments(*), customers(name,doc,phone,email,address,comuna,city,giro), credit_notes(number,total,fiscal_documents(*)), fiscal_documents(*), branches(name,is_main,address,comuna,city,phone,sii_code)').eq('id', id).single()
  if (error) throw new Error(error.message)
  return data as any
}

export default function Receipt({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast()
  const { data: s, error, reload } = useLoad(() => loadSale(saleId), [saleId]); const [ret, setRet] = useState(false); const [mode, setMode] = useState<'carta' | 'ticket'>('carta'); const [wa, setWa] = useState<string | null>(null)
  if (!s) return <Modal title="Documento" onClose={onClose}><Loading error={error} /></Modal>
  const fd = (s.fiscal_documents || [])[0] as FD | undefined, cl = isCL()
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
    {(s.credit_notes || []).map((n: any) => { const nf = (n.fiscal_documents || [])[0] as FD | undefined
      return nf ? <FiscalStatus key={nf.id} fd={nf} label={n.number} admin={can(me, 'supervisa')} onChange={reload} /> : null })}
    {mode === 'ticket' ? <div className="inv-doc ticket">
      <div style={{ textAlign: 'center' }}>{co.logo_path && <img className="doc-logo" onError={(e) => { e.currentTarget.style.display = 'none' }} src={logoUrl(co.logo_path)} alt="" />}<b>{co.name}</b><br />{cfg().idShort} {idFmt(co.rif)}<br />{co.address}{brLine && <><br />{brLine}</>}</div><hr />
      {docTitle} {fd?.folio ? 'Folio Nº ' + fd.folio : s.number}<br />{fd && <>Venta {s.number}{fd.control_number ? ' · Control ' + fd.control_number : ''}<br /></>}{fdate(s.created_at)} {ftime(s.created_at)}<br />Cliente: {k ? `${k.name} ${idFmt(k.doc)}` : fd ? 'Consumidor final' : 'Cliente general'}{seller && <><br />Cajero: {seller}</>}<hr />
      {items.map((i) => <div key={i.id}>{Number(i.qty)} x {i.name}{Number(i.tax_rate) || !Number(co.iva) ? '' : ' (E)'}{row(B(G(i, i.price)) + (Number(i.discount_pct) ? ` (-${Number(i.discount_pct)}%)` : ''), B(G(i, i.price * i.qty)))}</div>)}<hr />
      {row(cl ? 'Neto' : 'Subtotal', B(s.subtotal))}{Number(s.discount) > 0 && row('Ahorro', B(s.discount))}{(Number(s.iva) > 0 || Number(co.iva) > 0) && row(`IVA ${Number(ivaP)}%`, B(s.iva))}{Number(s.igtf) > 0 && row('IGTF', B(s.igtf))}
      <b>{row('TOTAL', B(grand))}</b>{!cl && <>Ref. {usd(grand)} · tasa {num(r)}</>}<hr />
      {pays.map((p) => <div key={p.id}>{pmName(p.method_id, p.method)} {fmtNative(Number(p.amount_native), p.method)}{p.reference ? ' ref ' + p.reference : ''}</div>)}
      {Number(s.change_amount) > 0 && <div>Vuelto {s.change_currency === 'USD' ? usd(s.change_amount) : B(s.change_amount)}</div>}
      {fd?.status === 'aceptado' && <><hr /><Timbre fd={fd} cl={cl} code={qrText()} small /></>}
      {co.receipt_footer && <><hr /><div style={{ textAlign: 'center' }}>{co.receipt_footer}</div></>}<div style={{ textAlign: 'center', fontSize: 10, marginTop: 4 }}>{fd ? (fd.provider.startsWith('simulador') ? 'SIMULACIÓN · sin validez tributaria' : '') : cl ? 'Documento no tributario' : 'Documento no fiscal'}</div>
    </div> : <div className="inv-doc">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}><div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>{co.logo_path && <img className="doc-logo" onError={(e) => { e.currentTarget.style.display = 'none' }} src={logoUrl(co.logo_path)} alt="" />}<div><h2>{co.name}</h2>{fd && co.legal_name && co.legal_name !== co.name && <div><b>{co.legal_name}</b></div>}<div>{cfg().idShort} {idFmt(co.rif)}{fd && co.giro ? <><br />Giro: {co.giro}</> : null}{fd && co.activity_code ? <> · Act. {co.activity_code}</> : null}<br />{[co.address, fd ? co.comuna : null, fd ? co.city : null, co.phone].filter(Boolean).join(' · ')}{brLine && <><br />{brLine}</>}</div></div></div>
        <div style={{ textAlign: 'right' }}><b>{docTitle}</b><br />{fd?.folio ? <>Folio Nº {fd.folio}<br /></> : null}{fd?.control_number ? <>Nº de control: {fd.control_number}<br /></> : !cl && !fd ? <>Nº de control: <i>asignado por la imprenta digital</i><br /></> : null}{fd ? 'Venta ' : 'Nº '}{s.number}<br />{fdate(s.created_at)} {ftime(s.created_at)}</div></div>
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
      <button className="btn ghost" onClick={() => setWa(k?.phone || '')}>Enviar por WhatsApp</button><a className="btn ghost" style={{ display: 'inline-grid', placeItems: 'center', textDecoration: 'none' }} href={`mailto:${encodeURIComponent(k?.email || '')}?subject=${encodeURIComponent(docLine + ' · ' + co.name)}&body=${encodeURIComponent(waText())}`}>Enviar por correo</a>{s.status !== 'devuelta' && <button className="btn ghost" onClick={() => setRet(true)}>{me!.role === 'admin' ? 'Devolución o nota de crédito' : 'Devolución (autoriza el administrador)'}</button>}<button className="btn ghost" onClick={onClose}>Cerrar</button></div>
    {wa !== null && <div className="panel" style={{ background: 'var(--zone)', border: 0 }}><div className="fgrid" style={{ alignItems: 'end' }}>
      <div className="field"><label htmlFor="wa-p">Teléfono del cliente</label><input id="wa-p" type="tel" value={wa} onChange={(e) => setWa(e.target.value)} placeholder="0412-555-0000" /></div>
      {wa.replace(/\D/g, '').length >= (cfg().phonePrefix === '56' ? 9 : 10) ? <a className="btn" style={{ display: 'inline-grid', placeItems: 'center', textDecoration: 'none', background: '#128c4a' }} href={waLink(wa)} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>
        : <span className="note">Escribe un teléfono válido</span>}</div></div>}
    {ret && <ReturnModal sale={s} onClose={() => setRet(false)} onDone={(n) => { setRet(false); reload(); toast('Nota de crédito ' + n + ' emitida') }} />}
  </Modal>
}

type FD = { id: string; doc_type: 'boleta' | 'factura' | 'nota_credito'; status: 'pendiente' | 'aceptado' | 'rechazado' | 'anulado'; provider: string; folio: number | null; control_number: string | null; error: string | null; response?: any }

/** Estado del documento fiscal de la venta: emitiendo, aceptado (modo prueba o real) o rechazado con reintento. */
function FiscalStatus({ fd, admin, onChange, label }: { fd: FD; admin: boolean; onChange: () => void; label?: string }) {
  const toast = useToast(); const [busy, setBusy] = useState(false)
  const run = async (fn: string) => { setBusy(true); try { const r = await rpc(fn, { p_doc: fd.id }); toast(r.status === 'aceptado' ? 'Documento aceptado' : r.status === 'rechazado' ? 'Rechazado: ' + r.error : 'Documento en proceso'); onChange() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  const name = (fd.doc_type === 'boleta' ? 'Boleta' : fd.doc_type === 'factura' ? 'Factura' : 'Nota de crédito') + (label ? ' ' + label : '')
  return <div className={'fiscal-st ' + fd.status}>
    {fd.status === 'aceptado' && <span><b>{name} emitida</b>{fd.folio ? ' · folio ' + fd.folio : ''}{fd.control_number ? ' · control ' + fd.control_number : ''}</span>}
    {fd.status === 'pendiente' && <span><b>Emitiendo {name.toLowerCase()}…</b> {fd.error ? fd.error : 'Si no hay conexión con el proveedor, se reintenta sola.'}</span>}
    {fd.status === 'rechazado' && <span><b>{name} rechazada:</b> {fd.error}</span>}
    {fd.provider.startsWith('simulador') && <span className="fiscal-sim">SIMULACIÓN · sin validez tributaria</span>}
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
  const sim = fd.provider.startsWith('simulador')
  return <div className={'timbre' + (small ? ' sm' : '')}>
    {img ? <img src={img} alt={cl ? 'Timbre electrónico' : 'Código QR del documento'} /> : <div className="timbre-ph" />}
    <div>{cl ? <><b>Timbre electrónico SII</b><br />{sim ? 'TIMBRE SIMULADO · sin validez tributaria' : 'Verifique documento en sii.cl'}</>
      : <><b>Factura digital</b>{fd.control_number ? <><br />Nº de control {fd.control_number}</> : null}<br />{sim ? 'QR SIMULADO · sin validez tributaria' : 'Emitida por imprenta digital autorizada'}</>}</div>
  </div>
}
