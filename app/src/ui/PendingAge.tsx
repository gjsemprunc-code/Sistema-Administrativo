import { useEffect, useState } from 'react'
import { useSync, pendingHours } from '../lib/offline'

/** Aviso en el equipo cuando hay ventas sin enviar hace 12 horas o más (a las 24 horas, en rojo).
 *  Sus boletas o facturas recién se emiten cuando la venta llega al sistema, y pasados 7 días ya no se aceptan. */
export default function PendingAge() {
  const s = useSync(); const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 5 * 60000); return () => clearInterval(t) }, [])
  const h = pendingHours(s), n = s.pending.length
  if (h < 12) return null
  const ventas = n === 1 ? '1 venta' : `${n} ventas`, edad = h >= 48 ? `${Math.floor(h / 24)} días` : `${Math.floor(h)} horas`
  return <div className={'agebar' + (h >= 24 ? ' red' : '')} role="alert">
    {h >= 24
      ? <><b>{ventas} sin enviar desde hace {edad}.</b> Conecta este equipo a internet ahora y avisa al administrador: sus documentos fiscales se están emitiendo con atraso.{h >= 144 && <> Después de 7 días el sistema ya no las acepta.</>}</>
      : <><b>{ventas} sin enviar desde hace {edad}.</b> Se envían solas al volver internet; conecta este equipo cuanto antes para que se emitan sus documentos.</>}
  </div>
}
