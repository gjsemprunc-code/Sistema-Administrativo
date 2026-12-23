// Modo sin conexión: copia local de datos y cola de ventas pendientes (en IndexedDB).
// Las ventas guardadas sin internet se envían al volver la conexión. El servidor (register_sale)
// usa client_ref para no duplicar una venta aunque llegue dos veces, y recalcula todo.
import { useEffect, useState } from 'react'
import { rpc } from './supabase'
import { idb, idbPut, idbGet, idbDel, idbSalesOf, idbCacheKeys } from './idb'

export const isNetErr = (e: unknown) => !navigator.onLine || /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(String((e as any)?.message || e))

const K = (uid: string, what: string) => `cc:${what}:${uid}`
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : d } catch { return d } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true } catch { return false } }

// Las ventas sin conexión y la copia de datos viven en IndexedDB (mucho más espacio que localStorage, y el navegador no
// las borra si se le concede almacenamiento persistente). Si el navegador no tiene IndexedDB, se usa localStorage.
let useIdb: boolean | null = null
const idbOk = async () => { if (useIdb === null) useIdb = await idb().then(() => true, () => false); return useIdb }

// ---------- copia local de datos ----------
export async function saveCache(uid: string, name: string, data: unknown) {
  const v = { at: Date.now(), data }
  if (await idbOk()) { try { await idbPut('cache', v, name + ':' + uid); try { localStorage.removeItem(K(uid, 'cache:' + name)) } catch { /* nada */ } return } catch { /* sigue abajo */ } }
  write(K(uid, 'cache:' + name), v)
}
export async function loadCache<T,>(uid: string, name: string): Promise<{ at: number; data: T } | null> {
  if (await idbOk()) { try { const v = await idbGet<{ at: number; data: T }>('cache', name + ':' + uid); if (v) return v } catch { /* sigue abajo */ } }
  return read(K(uid, 'cache:' + name), null)
}

// ---------- cola de ventas ----------
export type Pending = {
  client_ref: string; payload: any; created_at: string
  preview: { number?: string; customer: string | null; items: { name: string; qty: number; price: number; taxable: boolean }[]; sub: number; iva: number; total: number; desc: number; igtf: number; change: number; changeCur: 'USD' | 'VES'; rate: number; pays: { method: string; method_id?: string; label?: string; amount_native: number; reference?: string }[] }
  error?: string
}
type Rec = Pending & { uid: string; status: 'pending' | 'failed' }
type State = { online: boolean; syncing: boolean; pending: Pending[]; failed: Pending[] }
let uidNow = ''; let state: State = { online: navigator.onLine, syncing: false, pending: [], failed: [] }
const subs = new Set<(s: State) => void>(); const notices = new Set<(m: string) => void>()
const emit = () => { state = { ...state }; subs.forEach((f) => f(state)) }
const strip = ({ uid: _u, status: _s, ...p }: Rec): Pending => p

// almacenamiento de las ventas: un registro por venta (dos pestañas nunca se pisan la cola)
async function listRecs(uid: string): Promise<Rec[]> {
  const l = (await idbOk()) ? await idbSalesOf<Rec>(uid) : read<Rec[]>(K(uid, 'ventas'), [])
  return l.sort((a, b) => a.created_at.localeCompare(b.created_at))
}
async function putRec(r: Rec) {
  if (await idbOk()) return idbPut('ventas', r)
  const l = read<Rec[]>(K(r.uid, 'ventas'), []).filter((x) => x.client_ref !== r.client_ref)
  if (!write(K(r.uid, 'ventas'), [...l, r])) throw new Error('almacenamiento lleno')
}
async function delRec(uid: string, ref: string) {
  if (await idbOk()) return idbDel('ventas', ref)
  write(K(uid, 'ventas'), read<Rec[]>(K(uid, 'ventas'), []).filter((x) => x.client_ref !== ref))
}
const chan = 'BroadcastChannel' in globalThis ? new BroadcastChannel('cc-ventas') : null
async function refresh(tell = false) {
  if (!uidNow) return
  const uid = uidNow; const l = await listRecs(uid).catch(() => null); if (!l || uid !== uidNow) return
  state.pending = l.filter((r) => r.status === 'pending').map(strip); state.failed = l.filter((r) => r.status === 'failed').map(strip); emit()
  if (tell) chan?.postMessage(uid)
}
chan?.addEventListener('message', (e) => { if (e.data === uidNow) refresh() })

/** Las ventas de la versión anterior (localStorage) pasan a IndexedDB; se borran de allá solo después de guardarlas. */
async function migrate(uid: string) {
  if (!(await idbOk())) return
  const old: [string, 'pending' | 'failed'][] = [[K(uid, 'queue'), 'pending'], [K(uid, 'failed'), 'failed']]
  for (const [k, status] of old) {
    const l = read<Pending[]>(k, []); if (!l.length) continue
    for (const p of l) await idbPut('ventas', { ...p, uid, status })
    try { localStorage.removeItem(k) } catch { /* nada */ }
  }
}

export function bindUser(uid: string) {
  uidNow = uid
  navigator.storage?.persist?.().catch(() => {})      // pide que el navegador no borre los datos de la caja
  migrate(uid).catch(() => {}).then(() => refresh()).then(() => { if (state.pending.length) setTimeout(syncNow, 500) })
}
/** Al cerrar sesión: borra la copia local (catálogo, perfil) de ese usuario. Las ventas sin enviar se conservan
 *  y se envían la próxima vez que ese usuario entre. */
export function clearLocal(uid: string) {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i) || ''
      if ((k.startsWith('cc:cache:') && k.endsWith(':' + uid)) || k === 'cc:me:' + uid) localStorage.removeItem(k)
    }
  } catch { /* sin acceso al almacenamiento */ }
  idbOk().then(async (ok) => { if (ok) await idbCacheKeys().then((ks) => Promise.all(ks.filter((k) => String(k).endsWith(':' + uid)).map((k) => idbDel('cache', String(k))))) }).catch(() => {})
  if (uidNow === uid) { uidNow = ''; state.pending = []; state.failed = []; emit() }
}
/** Guarda una venta sin conexión. Si el equipo no puede guardarla, lanza un error: la venta NO queda registrada. */
export async function enqueue(p: Pending) {
  if (!uidNow) throw new Error('Sesión no disponible')
  try { await putRec({ ...p, uid: uidNow, status: 'pending' }) }
  catch { throw new Error('No se pudo guardar la venta en este equipo (almacenamiento lleno o bloqueado). La venta NO quedó registrada: no entregues la mercadería; libera espacio en el equipo o espera la conexión.') }
  await refresh(true)
}
export async function discardFailed(ref: string) { await delRec(uidNow, ref); await refresh(true) }
export async function retryFailed(ref: string) {
  const f = state.failed.find((x) => x.client_ref === ref); if (!f) return
  await putRec({ ...f, error: undefined, uid: uidNow, status: 'pending' }); await refresh(true); syncNow()
}
export const onSyncNotice = (f: (m: string) => void) => { notices.add(f); return () => { notices.delete(f) } }

async function sendAll(uid: string) {
  // se lee la cola desde el almacenamiento en cada vuelta: incluye lo que guardaron otras pestañas
  for (;;) {
    if (uid !== uidNow || !navigator.onLine) return
    const it = (await listRecs(uid)).find((r) => r.status === 'pending'); if (!it) return
    try {
      const r = await rpc('register_sale', { p: it.payload })
      await delRec(uid, it.client_ref); await refresh(true)
      notices.forEach((f) => f(`Venta sincronizada: ${r.number}${r.duplicate ? ' (ya estaba registrada)' : ''}`))
    } catch (e: any) {
      if (isNetErr(e)) return            // sigue sin conexión: se reintenta después
      await putRec({ ...it, status: 'failed', error: e.message }); await refresh(true)
      notices.forEach((f) => f('Una venta sin conexión no se pudo registrar: ' + e.message))
    }
  }
}
export async function syncNow() {
  if (state.syncing || !uidNow || !navigator.onLine) return
  await refresh(); if (!state.pending.length) return
  state.syncing = true; emit(); const uid = uidNow
  try {
    // una sola pestaña envía a la vez (el servidor igual descarta duplicados por client_ref)
    if (navigator.locks) await navigator.locks.request('cc-sync:' + uid, { ifAvailable: true }, async (lock) => { if (lock) await sendAll(uid) })
    else await sendAll(uid)
  } finally { state.syncing = false; emit() }
}

addEventListener('online', () => { state.online = true; emit(); syncNow() })
addEventListener('offline', () => { state.online = false; emit() })
setInterval(() => { if (navigator.onLine !== state.online) { state.online = navigator.onLine; emit() } syncNow() }, 20000)

/** Horas desde la venta más antigua que sigue sin enviarse en este equipo (0 si no hay). */
export const pendingHours = (s: { pending: Pending[] }, now = Date.now()) =>
  s.pending.length ? Math.max(0, (now - Math.min(...s.pending.map((p) => new Date(p.created_at).getTime()))) / 36e5) : 0

export function useSync() {
  const [s, setS] = useState(state)
  useEffect(() => { subs.add(setS); setS(state); return () => { subs.delete(setS) } }, [])
  return s
}
