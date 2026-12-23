import { useEffect, useState, type ReactNode } from 'react'
import { useSession } from '../lib/session'
import { ROLES, num } from '../lib/format'
import { Brand, CoLogo } from '../ui/kit'
import NetStatus from '../ui/NetStatus'
import PendingAge from '../ui/PendingAge'
import { useSync } from '../lib/offline'
import { canSee, ROLE_MENUS, type Role } from '../lib/menus'
import { loadCatalog } from '../lib/pos'
import ErrorBoundary from '../ui/ErrorBoundary'
import { setView } from '../lib/monitor'

export type View = { id: string; label: string; roles: ('super' | 'admin' | 'empleado')[]; render: () => ReactNode }

/** Marco común: menú lateral según el rol, barra superior con la tasa, ruta en el #hash. */
export default function Shell({ views, onRate }: { views: View[]; onRate: () => void }) {
  const { me, logout } = useSession(); const sync = useSync()
  const out = () => { if (sync.pending.length && !window.confirm(`Tienes ${sync.pending.length} ventas por sincronizar. Se enviarán cuando vuelvas a entrar con conexión en este equipo. ¿Salir de todas formas?`)) return; logout() }
  // super: sus vistas; usuarios de comercio: las secciones de su rol (y 'Mi cuenta')
  const mine = views.filter((v) => me && (me.role === 'super' ? v.roles.includes('super') : v.id === 'cuenta' || !!ROLE_MENUS[me.role as Role]?.includes(v.id)) && canSee(me, v.id))
  const pick = () => { const h = location.hash.slice(1); return mine.find((v) => v.id === h) ? h : mine[0]?.id }
  const [cur, setCur] = useState(pick)
  useEffect(() => { if (me?.company) loadCatalog(me.id).catch(() => {}) }, [me?.id, me?.company?.id])
  useEffect(() => { const f = () => setCur(pick()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) })
  const go = (id: string) => { location.hash = id; setCur(id); scrollTo(0, 0) }
  const v = mine.find((x) => x.id === cur) || mine[0]
  if (!me || !v) return null
  setView(v.id)
  const c = me.company
  return <div className="app">
    <aside className="side">
      <div className="brand"><div className="logo"><CoLogo path={c?.logo_path} /></div><div><b>Administrativo</b><small>{c ? c.name : 'Panel de la plataforma'}</small></div></div>
      <nav className="nav" aria-label="Secciones">{mine.map((x) => <button key={x.id} className={x.id === v.id ? 'on' : ''} onClick={() => go(x.id)}>{x.label}</button>)}</nav>
      <div className="who"><span><b>{me.name}</b><span className="hide-s"> · {ROLES[me.role]}</span></span><button onClick={out}>Salir</button></div>
    </aside>
    <div>
      <div className="topbar"><h1>{v.label}</h1>{c && <NetStatus />}{c && c.country !== 'CL' && <button className="rate" onClick={onRate} title={c.rate_auto ? 'Tasa oficial BCV, se actualiza sola' : 'Tasa puesta a mano'}>Tasa: Bs {num(c.rate)}{c.rate_auto === false && <small> · manual</small>}</button>}</div>
      <main className="main">{c && <PendingAge />}<ErrorBoundary key={v.id} where={v.id}>{v.render()}</ErrorBoundary><footer className="pagefoot"><Brand /></footer></main>
    </div>
  </div>
}
