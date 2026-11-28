import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { sb, rpc, loginEmail } from './supabase'
import { isNetErr, bindUser, onSyncNotice } from './offline'

export type Company = {
  id: string; name: string; rif: string; prefix: string; rate: number; rate_at: string | null; iva: number; igtf: boolean
  taxpayer: string; max_discount: number; receipt_footer: string | null; status: string; plan: string; price_lists: { key: string; name: string }[]
  phone: string | null; address: string | null; business_type: string; logo_path: string | null; menus: { admin?: string[]; empleado?: string[] } | null
}
export type Me = { id: string; name: string; username: string; role: 'super' | 'admin' | 'empleado'; must_change_password: boolean; menus?: string[] | null; company: Company | null }

type Ctx = {
  me: Me | null; loading: boolean
  login: (user: string, pass: string) => Promise<void>
  logout: (why?: string) => Promise<void>
  refresh: () => Promise<void>
}
const SessionCtx = createContext<Ctx>(null as any)
export const useSession = () => useContext(SessionCtx)

const IDLE_MS = 15 * 60 * 1000

export function SessionProvider({ children, onNotice }: { children: ReactNode; onNotice: (m: string) => void }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const idle = useRef<number | undefined>(undefined)

  const refresh = useCallback(async () => {
    const { data } = await sb.auth.getSession()
    if (!data.session) { setMe(null); return }
    const key = 'cc:me:' + data.session.user.id
    let w: Me | null = null
    try { w = await rpc<Me | null>('whoami') } catch (e) {
      if (isNetErr(e)) { const c = localStorage.getItem(key); if (c) { const m = JSON.parse(c) as Me; setMe(m); bindUser(m.id); return } }
    }
    if (!w) { localStorage.removeItem(key); await sb.auth.signOut(); setMe(null); onNotice('Tu acceso está desactivado o el comercio está suspendido.'); return }
    localStorage.setItem(key, JSON.stringify(w)); setMe(w); bindUser(w.id)
  }, [onNotice])

  useEffect(() => onSyncNotice(onNotice), [onNotice])
  useEffect(() => {
    refresh().finally(() => setLoading(false))
    const { data } = sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') setMe(null) })
    return () => data.subscription.unsubscribe()
  }, [refresh])

  const logout = useCallback(async (why?: string) => {
    await sb.auth.signOut(); setMe(null); if (why) onNotice(why)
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

  return <SessionCtx.Provider value={{ me, loading, login, logout, refresh }}>{children}</SessionCtx.Provider>
}
