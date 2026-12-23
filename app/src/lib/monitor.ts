import { sb } from './supabase'

/** Versión publicada (commit de Vercel) o 'local'. */
export const APP_VERSION: string = __APP_VERSION__

const seen = new Map<string, number>()
let view = ''
/** La sección que se está viendo (la marca Shell al cambiar de sección). */
export const setView = (id: string) => { view = id }

/** Registra un error de la aplicación en el servidor. Nunca lanza: si no se puede registrar, se descarta. */
export function reportError(err: unknown, where = '') {
  try {
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err))
    const message = (e.message || String(e)).slice(0, 500)
    const stack = (e.stack || '').slice(0, 2000)
    // ruido que no es del sistema: extensiones del navegador, avisos del propio navegador y cortes de red
    if (/chrome-extension:|moz-extension:|safari-extension:/.test(stack)) return
    if (/ResizeObserver loop|Failed to fetch|NetworkError|Load failed|AbortError/i.test(message) || !navigator.onLine) return
    // el mismo error en este equipo, como mucho una vez por minuto
    const k = message + '|' + stack.split('\n')[1]; const now = Date.now()
    if ((seen.get(k) || 0) > now - 60_000) return
    seen.set(k, now)
    const route = (where || view || location.hash.slice(1) || 'inicio').slice(0, 60)
    sb.auth.getSession().then(({ data }) => {
      if (!data.session) return
      sb.rpc('log_client_error', { p_message: message, p_stack: stack, p_route: route, p_version: APP_VERSION, p_agent: navigator.userAgent.slice(0, 160) }).then(() => {}, () => {})
    }, () => {})
  } catch { /* el monitoreo nunca debe romper la aplicación */ }
}

/** Errores sin capturar de todo el navegador. */
export function installMonitor() {
  addEventListener('error', (ev) => reportError(ev.error || ev.message))
  addEventListener('unhandledrejection', (ev) => reportError(ev.reason))
}
