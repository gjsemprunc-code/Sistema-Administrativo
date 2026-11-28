import { useState } from 'react'
import { useSync, syncNow, retryFailed, discardFailed } from '../lib/offline'
import { usd, fdate, ftime } from '../lib/format'
import { Modal } from './kit'

/** Indicador de conexión y ventas por sincronizar (barra superior). */
export default function NetStatus() {
  const s = useSync(); const [open, setOpen] = useState(false); const n = s.pending.length, f = s.failed.length
  const label = !s.online ? `Sin internet${n ? ` · ${n} ${n === 1 ? 'venta' : 'ventas'} por sincronizar` : ''}` : s.syncing ? `Sincronizando ${n}…` : n ? `${n} por sincronizar` : 'En línea'
  return <>
    <button className={'net' + (!s.online ? ' off' : s.syncing ? ' sync' : '')} style={{ background: 'none', border: 0, cursor: n || f ? 'pointer' : 'default', padding: 4 }} onClick={() => (n || f) && setOpen(true)} aria-label={'Estado de conexión: ' + label}>
      <i />{label}{f > 0 && <span className="badge red" style={{ marginLeft: 6 }}>{f} con problema</span>}</button>
    {open && <Modal title="Ventas sin conexión" onClose={() => setOpen(false)} wide>
      {n > 0 && <><h3 style={{ margin: 0 }}>Por sincronizar ({n})</h3><p className="note">Se envían solas cuando hay internet. El servidor no las duplica aunque lleguen dos veces.</p>
        <table><tbody>{s.pending.map((p) => <tr key={p.client_ref}><td>{fdate(p.created_at)} {ftime(p.created_at)}<br /><span className="sub">{p.preview.customer || 'Cliente general'} · {p.preview.items.length} productos</span></td><td className="r">{usd(p.preview.total)}</td></tr>)}</tbody></table>
        <button className="btn" disabled={!s.online || s.syncing} onClick={() => syncNow()}>{s.online ? 'Sincronizar ahora' : 'Esperando conexión…'}</button></>}
      {f > 0 && <><h3 style={{ margin: '8px 0 0' }}>No se pudieron registrar ({f})</h3><p className="note">El servidor las rechazó (por ejemplo, ya no había existencia). Revísalas con el administrador.</p>
        <table><tbody>{s.failed.map((p) => <tr key={p.client_ref}><td>{fdate(p.created_at)} {ftime(p.created_at)} · {usd(p.preview.total)}<br /><span className="sub" style={{ color: 'var(--red)' }}>{p.error}</span></td>
          <td className="r"><button className="btn sm ghost" onClick={() => retryFailed(p.client_ref)}>Reintentar</button> <button className="btn sm ghost" onClick={() => { if (confirmDiscard()) discardFailed(p.client_ref) }}>Descartar</button></td></tr>)}</tbody></table></>}
    </Modal>}
  </>
}
const confirmDiscard = () => window.confirm('¿Descartar esta venta? No se registrará en el sistema. Hazlo solo si ya la resolviste con el administrador.')
