import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { sb, rpc, loginEmail } from './supabase'
import { isNetErr, bindUser, onSyncNotice, clearLocal } from './offline'
import { setCountry } from './country'

export type Company = {
  id: string; name: string; rif: string; prefix: string; rate: number; rate_at: string | null; iva: number; igtf: boolean; igtf_rate?: number; credit_grace?: number
  taxpayer: string; max_discount: number; discount_caps?: Record<string, { pct: number; amt: number | null }>; receipt_footer: string | null; status: string; plan: string; price_lists: { key: string; name: string }[]
  phone: string | null; address: string | null; business_type: string; rate_auto?: boolean; show_receipt?: boolean; country?: 'VE' | 'CL'; legal_name?: string | null; giro?: string | null; activity_code?: string | null; comuna?: string | null; city?: string | null; fiscal_provider?: string | null; logo_path: string | null; menus: { admin?: string[]; empleado?: string[] } | null
}
export type Me = { id: string; name: string; username: string; role: 'super' | 'admin' | 'supervisor' | 'inventario' | 'compras' | 'empleado'; must_change_password: boolean; menus?: string[] | null; company: Company | null }

type Ctx = {
  me: Me | null; loading: boolean
  login: (user: string, pass: string) => Promise<void>
  logout: (why?: string) => Promise<void>
  refresh: () => Promise<void>
  aal: { current: string | null; next: string | null }
}
const SessionCtx = createContext<Ctx>(null as any)
export const useSession = () => useContext(SessionCtx)

const IDLE_MS = 15 * 60 * 1000

export function SessionProvider({ children, onNotice }: { children: ReactNode; onNotice: (m: string) => void }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const idle = useRef<number | undefined>(undefined); const last = useRef('')
  const [aal, setAal] = useState<{ current: string | null; next: string | null }>({ current: null, next: null })
  const readAal = useCallback(async () => { const { data } = await sb.auth.mfa.getAuthenticatorAssuranceLevel(); const v = { current: data?.currentLevel ?? null, next: data?.nextLevel ?? null }
    setAal((o) => (o.current === v.current && o.next === v.next ? o : v)) }, [])

  const refresh = useCallback(async () => {
    const { data } = await sb.auth.getSession()
    if (!data.session) { setMe(null); return }
    await readAal().catch(() => {})
    const key = 'cc:me:' + data.session.user.id
    let w: Me | null = null
    try { w = await rpc<Me | null>('whoami') } catch (e) {
      if (isNetErr(e)) { const c = localStorage.getItem(key); if (c) { const m = JSON.parse(c) as Me; setCountry(m.company?.country); setMe(m); bindUser(m.id); return } }
    }
    if (!w) { localStorage.removeItem(key); await sb.auth.signOut(); setMe(null); onNotice('Tu acceso está desactivado o el comercio está suspendido.'); return }
    setCountry(w.company?.country)
    const js = JSON.stringify(w); localStorage.setItem(key, js); bindUser(w.id)
    if (js === last.current) return                       // sin cambios: no se vuelve a dibujar todo
    const prev = last.current ? (JSON.parse(last.current) as Me) : null; last.current = js; setMe(w)
    if (prev?.company && w.company && w.company.country !== 'CL' && Number(prev.company.rate) !== Number(w.company.rate)) onNotice('La tasa del día cambió a Bs ' + Number(w.company.rate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  }, [onNotice, readAal])

  // la tasa y los permisos se vuelven a consultar cada 3 minutos y al volver a la aplicación
  useEffect(() => {
    if (!me) return
    const tick = () => { if (navigator.onLine && document.visibilityState === 'visible') refresh().catch(() => {}) }
    const t = window.setInterval(tick, 3 * 60 * 1000); document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [!!me, refresh]) // eslint-disable-line

  useEffect(() => onSyncNotice(onNotice), [onNotice])
  useEffect(() => {
    refresh().finally(() => setLoading(false))
    const { data } = sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') setMe(null) })
    return () => data.subscription.unsubscribe()
  }, [refresh])

  const logout = useCallback(async (why?: string) => {
    const { data } = await sb.auth.getSession(); const uid = data.session?.user.id
    await sb.auth.signOut().catch(() => {}); if (uid) clearLocal(uid); last.current = ''; setMe(null); if (why) onNotice(why)
  }, [onNotice])

  // cierre de sesión por inactividad
  useEffect(() => {
    if (!me) return
    const bump = () => { window.clearTimeout(idle.current); idle.current = window.setTimeout(() => logout('Sesión cerrada por inactividad'), IDLE_MS) }
    bump(); const evs = ['click', 'keydown', 'touchstart']
    evs.forEach((e) => document.addEventListener(e, bump, { passive: true }))
    return () => { window.clearTimeout(idle.current); evs.forEach((e) => document.removeEventListener(e, bump)) }
  }, [me, logout])

  const login = useCallback(async (user: string, pass: string) => {
    const { error } = await sb.auth.signInWithPassword({ email: loginEmail(user), password: pass })
    if (error) throw new Error(/invalid/i.test(error.message) ? 'Usuario o contraseña incorrectos.' : /rate|many/i.test(error.message) ? 'Demasiados intentos. Espera un momento.' : error.message)
    await refresh()
  }, [refresh])

  return <SessionCtx.Provider value={{ me, loading, login, logout, refresh, aal }}>{children}</SessionCtx.Provider>
}
