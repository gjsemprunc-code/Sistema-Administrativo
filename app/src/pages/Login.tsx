import { useState, type FormEvent } from 'react'
import { useSession } from '../lib/session'
import { Brand } from '../ui/kit'

export default function Login() {
  const { login } = useSession()
  const [user, setUser] = useState(''); const [pass, setPass] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!user || !pass) return setErr('Escribe tu usuario y contraseña.')
    setBusy(true); setErr('')
    try { await login(user, pass) } catch (x: any) { setErr(x.message) } finally { setBusy(false) }
  }
  return <div className="login">
    <div className="art">
      <img className="login-logo" src="/servtec.png" alt="Logo de Services Technology · ServTec GS" width={112} height={112} />
      <h1>Administrativo</h1>
      <p>Sistema administrativo para comercios en Venezuela: ventas, compras, inventario, caja y reportes, en dólares y bolívares.</p>
      <Brand />
    </div>
    <form onSubmit={submit} autoComplete="on">
      <h2 style={{ margin: 0, fontSize: 28 }}>Iniciar sesión</h2>
      <div className="field"><label htmlFor="lu">Usuario o correo</label><input id="lu" autoCapitalize="none" autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} /></div>
      <div className="field"><label htmlFor="lp">Contraseña</label><input id="lp" type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} /></div>
      <button className="btn big" type="submit" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
      {err && <p className="note" style={{ color: 'var(--red)' }} role="alert">{err}</p>}
      <p className="note">¿Olvidaste tu contraseña? Pídele una nueva al administrador de tu comercio.</p>
    </form>
  </div>
}
