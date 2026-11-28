import { useEffect, useState, type ReactNode } from 'react'
import { useSession } from '../lib/session'
import { ROLES, num } from '../lib/format'
import { Logo } from '../ui/kit'

export type View = { id: string; label: string; roles: ('super' | 'admin' | 'empleado')[]; render: () => ReactNode }

/** Marco común: menú lateral según el rol, barra superior con la tasa, ruta en el #hash. */
export default function Shell({ views, onRate }: { views: View[]; onRate: () => void }) {
  const { me, logout } = useSession()
  const mine = views.filter((v) => me && v.roles.includes(me.role))
  const pick = () => { const h = location.hash.slice(1); return mine.find((v) => v.id === h) ? h : mine[0]?.id }
  const [cur, setCur] = useState(pick)
  useEffect(() => { const f = () => setCur(pick()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) })
  const go = (id: string) => { location.hash = id; setCur(id); scrollTo(0, 0) }
  const v = mine.find((x) => x.id === cur) || mine[0]
  if (!me || !v) return null
  const c = me.company
  return <div className="app">
    <aside className="side">
      <div className="brand"><div className="logo"><Logo /></div><div><b>Caja Clara</b><small>{c ? c.name : 'Panel de la plataforma'}</small></div></div>
      <nav className="nav" aria-label="Secciones">{mine.map((x) => <button key={x.id} className={x.id === v.id ? 'on' : ''} onClick={() => go(x.id)}>{x.label}</button>)}</nav>
      <div className="who"><span><b>{me.name}</b><span className="hide-s"> · {ROLES[me.role]}</span></span><button onClick={() => logout()}>Salir</button></div>
    </aside>
    <div>
      <div className="topbar"><h1>{v.label}</h1>{c && <button className="rate" onClick={onRate}>Tasa: Bs {num(c.rate)}</button>}</div>
      <main className="main">{v.render()}</main>
    </div>
  </div>
}
