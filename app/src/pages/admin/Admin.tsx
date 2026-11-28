import { useState } from 'react'
import { rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { num, fdate, ftime } from '../../lib/format'
import { Modal, useToast } from '../../ui/kit'

/** Tasa del día: el administrador la cambia; el vendedor solo la consulta. */
export function RateModal({ onClose }: { onClose: () => void }) {
  const { me, refresh } = useSession(); const toast = useToast(); const c = me!.company!
  const [v, setV] = useState(String(c.rate || '')); const [busy, setBusy] = useState(false)
  const save = async () => {
    const r = parseFloat(v); if (!(r > 0)) return toast('Escribe una tasa válida')
    setBusy(true); try { await rpc('set_rate', { p_rate: r }); await refresh(); toast('Tasa actualizada'); onClose() } catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }
  return <Modal title="Tasa del día" onClose={onClose}>
    {me!.role === 'admin' ? <>
      <div className="field"><label htmlFor="rv">Bolívares por dólar (tasa BCV)</label><input id="rv" type="number" step="0.01" min="0" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></div>
      {c.rate_at && <p className="note">Última actualización: {fdate(c.rate_at)} {ftime(c.rate_at)}</p>}
      <button className="btn big" onClick={save} disabled={busy}>Guardar tasa</button>
    </> : <><p style={{ margin: 0 }}>La tasa de hoy es <b>Bs {num(c.rate)}</b> por dólar.</p><p className="note">Solo el administrador puede cambiarla.</p></>}
  </Modal>
}

/** Inicio del administrador (versión inicial: alertas básicas; los indicadores llegan con las ventas). */
export function AdminInicio({ onRate }: { onRate: () => void }) {
  const { me } = useSession(); const c = me!.company!
  const rateOld = !c.rate_at || new Date(c.rate_at).toDateString() !== new Date().toDateString()
  return <>
    {rateOld ? <div className="panel" style={{ marginBottom: 16 }}><h3>Para atender hoy</h3><div className="mh" style={{ gap: 10, flexWrap: 'wrap' }}><span><span className="badge tag">!</span> {c.rate ? 'La tasa BCV no se ha actualizado hoy' : 'Configura la tasa BCV para empezar a vender'}</span><button className="btn sm ghost" onClick={onRate}>Actualizar tasa</button></div></div>
      : <div className="pstat okk" style={{ marginBottom: 16 }}>Todo en orden: no hay pendientes que atender hoy.</div>}
    <div className="kpis"><div className="kpi hi"><small>Comercio</small><span className="num" style={{ fontSize: 22 }}>{c.name}</span><em>{c.business_type} · RIF {c.rif}</em></div>
      <div className="kpi"><small>Tasa del día</small><span className="num">Bs {num(c.rate)}</span><em>{c.rate_at ? 'actualizada ' + fdate(c.rate_at) : 'sin configurar'}</em></div>
      <div className="kpi"><small>IVA</small><span className="num">{c.iva}%</span><em>{c.igtf ? 'cobra IGTF 3%' : 'sin IGTF'}</em></div></div>
  </>
}

export function Pendiente({ what }: { what: string }) {
  return <div className="panel" style={{ maxWidth: 620 }}><h3>{what}: en construcción</h3><p className="note">Esta sección llega en la próxima entrega. La lógica ya está lista en el servidor; falta conectar la pantalla.</p></div>
}
