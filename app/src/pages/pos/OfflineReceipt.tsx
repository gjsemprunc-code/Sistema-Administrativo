import { useSession } from '../../lib/session'
import { usd, num, fdate, ftime } from '../../lib/format'
import { M, fmtNative, type Method } from '../../lib/pos'
import type { Pending } from '../../lib/offline'
import { Modal, useToast } from '../../ui/kit'
import { logoUrl } from '../../lib/logo'
import { isCL, cfg, grossOf, idFmt } from '../../lib/country'

/** Comprobante provisional de una venta hecha sin conexión. El número definitivo lo asigna el servidor al sincronizar. */
export default function OfflineReceipt({ p, onClose }: { p: Pending; onClose: () => void }) {
  const { me } = useSession(); const co = me!.company!; const toast = useToast(); const v = p.preview, r = v.rate
  const cl = isCL(), B = (c: number) => (cl ? usd(c) : 'Bs ' + num(c / 100 * r)), grand = v.total + v.igtf
  const G = (i: { taxable: boolean }, n: number) => grossOf(n, i.taxable, Number(co.iva))
  const row = (a: string, b: string) => <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span>{a}</span><span>{b}</span></span>
  return <Modal title="Venta guardada sin conexión" onClose={onClose}>
    <p className="pstat due" style={{ margin: 0 }}>Comprobante provisional. La venta se registra en el servidor al volver internet y recibe su número definitivo; podrás reimprimirlo desde Ventas.</p>
    <div className="inv-doc ticket">
      <div style={{ textAlign: 'center' }}>{co.logo_path && <img className="doc-logo" onError={(e) => { e.currentTarget.style.display = 'none' }} src={logoUrl(co.logo_path)} alt="" />}<b>{co.name}</b><br />{cfg().idShort} {idFmt(co.rif)}</div><hr />
      COMPROBANTE PROVISIONAL<br />{fdate(p.created_at)} {ftime(p.created_at)}<br />Ref. interna {p.client_ref.slice(0, 8).toUpperCase()}<br />Cliente: {v.customer || 'Cliente general'}<hr />
      {v.items.map((i, k) => <div key={k}>{i.qty} x {i.name}{i.taxable ? '' : ' (E)'}{row(B(G(i, i.price)), B(G(i, i.price * i.qty)))}</div>)}<hr />
      {row(cl ? 'Neto' : 'Subtotal', B(v.sub))}{v.desc > 0 && row('Ahorro', B(v.desc))}{(Number(co.iva) > 0 || v.iva > 0) && row('IVA', B(v.iva))}{v.igtf > 0 && row('IGTF', B(v.igtf))}
      <b>{row('TOTAL', B(grand))}</b>{!cl && <>Ref. {usd(grand)} · tasa {num(r)}</>}<hr />
      {v.pays.map((x, k) => <div key={k}>{x.label || M[x.method as Method].n} {fmtNative(x.amount_native, x.method as Method)}{x.reference ? ' ref ' + x.reference : ''}</div>)}
      {v.change > 0 && <div>Vuelto {v.changeCur === 'USD' ? usd(v.change) : B(v.change)}</div>}
      {co.fiscal_provider && <div style={{ textAlign: 'center', marginTop: 4 }}><b>{(p.payload as any).doc_type === 'factura' ? 'Factura' : cl ? 'Boleta' : 'Factura'}: se emitirá al volver la conexión</b></div>}
      <div style={{ textAlign: 'center', fontSize: 10, marginTop: 4 }}>Pendiente de sincronizar · {cl ? 'documento no tributario' : 'documento no fiscal'}</div>
    </div>
    <div className="tools"><button className="btn" onClick={() => { try { window.print() } catch { toast('La impresión no está disponible') } }}>Imprimir</button><button className="btn ghost" onClick={onClose}>Cerrar</button></div>
  </Modal>
}
