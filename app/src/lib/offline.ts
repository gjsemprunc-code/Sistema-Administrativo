// Modo sin conexión: copia local del catálogo y cola de ventas pendientes.
// Las ventas guardadas sin internet se envían al volver la conexión. El servidor (register_sale)
// usa client_ref para no duplicar una venta aunque llegue dos veces, y recalcula todo.
import { useEffect, useState } from 'react'
import { rpc } from './supabase'

export const isNetErr = (e: unknown) => !navigator.onLine || /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(String((e as any)?.message || e))

const K = (uid: string, what: string) => `cc:${what}:${uid}`
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : d } catch { return d } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* almacenamiento lleno */ } }

// ---------- copia local de datos ----------
export const saveCache = (uid: string, name: string, data: unknown) => write(K(uid, 'cache:' + name), { at: Date.now(), data })
export const loadCache = <T,>(uid: string, name: string): { at: number; data: T } | null => read(K(uid, 'cache:' + name), null)

// ---------- cola de ventas ----------
export type Pending = {
  client_ref: string; payload: any; created_at: string
  preview: { number?: string; customer: string | null; items: { name: string; qty: number; price: number; taxable: boolean }[]; sub: number; iva: number; total: number; desc: number; igtf: number; change: number; changeCur: 'USD' | 'VES'; rate: number; pays: { method: string; method_id?: string; label?: string; amount_native: number; reference?: string }[] }
  error?: string
}
type State = { online: boolean; syncing: boolean; pending: Pending[]; failed: Pending[] }
let uidNow = ''; let state: State = { online: navigator.onLine, syncing: false, pending: [], failed: [] }
const subs = new Set<(s: State) => void>(); const notices = new Set<(m: string) => void>()
const emit = () => { state = { ...state }; subs.forEach((f) => f(state)) }
const persist = () => { if (!uidNow) return; write(K(uidNow, 'queue'), state.pending); write(K(uidNow, 'failed'), state.failed) }

export function bindUser(uid: string) {
  uidNow = uid; state.pending = read(K(uid, 'queue'), []); state.failed = read(K(uid, 'failed'), []); emit(); if (state.pending.length) setTimeout(syncNow, 500)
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
  if (uidNow === uid) { uidNow = ''; state.pending = []; state.failed = []; emit() }
}
export function enqueue(p: Pending) { state.pending = [...state.pending, p]; persist(); emit() }
export function discardFailed(ref: string) { state.failed = state.failed.filter((x) => x.client_ref !== ref); persist(); emit() }
export function retryFailed(ref: string) { const f = state.failed.find((x) => x.client_ref === ref); if (!f) return; state.failed = state.failed.filter((x) => x !== f); state.pending = [...state.pending, { ...f, error: undefined }]; persist(); emit(); syncNow() }
export const onSyncNotice = (f: (m: string) => void) => { notices.add(f); return () => { notices.delete(f) } }

export async function syncNow() {
  if (state.syncing || !state.pending.length || !navigator.onLine) return
  state.syncing = true; emit()
  try {
    while (state.pending.length) {
      const it = state.pending[0]
      try {
        const r = await rpc('register_sale', { p: it.payload })
        state.pending = state.pending.slice(1); persist(); emit()
        notices.forEach((f) => f(`Venta sincronizada: ${r.number}${r.duplicate ? ' (ya estaba registrada)' : ''}`))
      } catch (e: any) {
        if (isNetErr(e)) break            // sigue sin conexión: se reintenta después
        state.pending = state.pending.slice(1); state.failed = [...state.failed, { ...it, error: e.message }]; persist(); emit()
        notices.forEach((f) => f('Una venta sin conexión no se pudo registrar: ' + e.message))
      }
    }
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
