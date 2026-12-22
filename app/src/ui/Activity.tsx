// Registro de actividad: qué cambió, quién, cuándo, el valor anterior y el nuevo, y el motivo.
import { useState } from 'react'
import { sb } from '../lib/supabase'
import { usd, fdate, ftime, ROLES } from '../lib/format'
import { isCL } from '../lib/country'
import { kindLabel, type Method } from '../lib/pos'
import { useLoad, Loading } from './kit'
import { useSession } from '../lib/session'

type Row = { id: number; created_at: string; user_id: string | null; action: string; entity: string | null; entity_id: string | null; changes: Record<string, any> | null; reason: string | null }

const MONEY = /^(costo|precio_|limite_credito)/
const LABEL: Record<string, string> = { iva: 'IVA', igtf: 'IGTF', igtf_tasa: 'tasa IGTF', rif: isCL() ? 'RUT' : 'RIF', razon_social: 'razón social', descuento_maximo: 'descuento máximo', pais: 'país', emision_fiscal: 'emisión fiscal', listas_de_precios: 'listas de precios', menus: 'menús', tasa_automatica: 'tasa automática', limite_credito: 'límite de crédito', lista_de_precios: 'lista de precios', codigo: 'código', filas: 'filas', pide_referencia: 'pide referencia', direccion: 'dirección', telefono: 'teléfono', codigo_sii: 'código SII' }
const label = (k: string) => LABEL[k] ?? (k.startsWith('precio_') ? 'precio ' + k.slice(7) : k.replace(/_/g, ' '))

/** Valor legible: montos en moneda, sí/no, roles, listas. */
export function fmtVal(k: string, v: any): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'boolean') return v ? 'sí' : 'no'
  if (MONEY.test(k) && typeof v === 'number') return usd(v)
  if (k === 'rol') return ROLES[v] || String(v)
  if (k === 'tipo') return kindLabel(v as Method)
  if (k === 'iva' || k === 'igtf_tasa' || k === 'descuento_maximo') return Number(v) + ' %'
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' && x ? x.name ?? x.key ?? JSON.stringify(x) : String(x))).join(', ') || 'ninguno'
  if (typeof v === 'object') return Object.entries(v).map(([a, b]) => `${a}: ${Array.isArray(b) ? b.length : b}`).join(' · ')
  return String(v)
}

export const FILTERS: [string, string][] = [['', 'Todo'], ['producto', 'Productos y precios'], ['comercio', 'Configuración'], ['usuario', 'Usuarios y permisos'], ['cliente', 'Clientes'], ['metodo_pago', 'Métodos de pago'], ['sucursal', 'Sucursales'], ['bodega', 'Bodegas'], ['exportacion', 'Exportaciones']]

/** Lista del registro. Con entityId muestra solo un registro (ej. el historial de un producto). */
export default function Activity({ entity, entityId, limit = 200, filters }: { entity?: string; entityId?: string; limit?: number; filters?: boolean }) {
  const iva = Number(useSession().me?.company?.iva || 0)
  // Chile: los precios se guardan netos; en productos gravados se muestran con IVA, como se escriben
  const show = (r: Row, k: string, v: any) => fmtVal(k, isCL() && r.entity === 'producto' && data?.taxed.has(r.entity_id!) && k.startsWith('precio_') && typeof v === 'number' ? Math.round(v * (1 + iva / 100) / 100) * 100 : v)
  const [kind, setKind] = useState(entity || '')
  const { data, error } = useLoad(async () => {
    const [rows, users] = await Promise.all([
      (() => { let q = sb.from('audit_log').select('id,created_at,user_id,action,entity,entity_id,changes,reason').order('created_at', { ascending: false }).limit(limit)
        if (kind) q = q.eq('entity', kind); if (entityId) q = q.eq('entity_id', entityId); return q.then(({ data, error }) => { if (error) throw new Error(error.message); return (data || []) as Row[] }) })(),
      sb.from('profiles').select('id,name'),
    ])
    const pids = isCL() ? [...new Set(rows.filter((r) => r.entity === 'producto' && r.entity_id).map((r) => r.entity_id!))] : []
    const taxed = new Set<string>(pids.length ? (((await sb.from('products').select('id,taxable').in('id', pids)).data || []) as { id: string; taxable: boolean }[]).filter((x) => x.taxable).map((x) => x.id) : [])
    return { rows, taxed, names: new Map(((users.data || []) as { id: string; name: string }[]).map((u) => [u.id, u.name])) }
  }, [kind, entityId])
  return <>
    {filters && <div className="chips" style={{ marginBottom: 10 }}>{FILTERS.map(([k, n]) => <button key={k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{n}</button>)}</div>}
    {!data ? <Loading error={error} /> : !data.rows.length ? <p className="note">{entityId ? 'Todavía no hay cambios registrados.' : 'No hay actividad registrada.'}</p>
      : <ul className="activity">{data.rows.map((r) => <li key={r.id}>
        <div className="act-h"><b>{r.action}</b><span className="sub">{fdate(r.created_at)} {ftime(r.created_at)} · {r.user_id ? data.names.get(r.user_id) || 'Usuario' : 'Sistema'}</span></div>
        {r.changes && Object.keys(r.changes).length > 0 && <div className="act-c">{Object.entries(r.changes).map(([k, v]) =>
          v && typeof v === 'object' && 'despues' in v
            ? <span key={k}>{label(k)}: {v.antes === null || v.antes === undefined ? <b>{show(r, k, v.despues)}</b> : <><s>{show(r, k, v.antes)}</s> → <b>{show(r, k, v.despues)}</b></>}</span>
            : <span key={k}>{label(k)}: <b>{fmtVal(k, v)}</b></span>)}</div>}
        {r.reason && <div className="act-r">Motivo: {r.reason}</div>}
      </li>)}</ul>}
    {data && isCL() && (entity === 'producto' || !entity || kind === 'producto') && <p className="note">Precios con IVA incluido (productos exentos, sin IVA). El costo es neto.</p>}
  </>
}
