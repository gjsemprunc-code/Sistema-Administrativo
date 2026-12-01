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
  const [show, setShow] = useState(false)
  return <div className="auth">
    <aside className="auth-art">
      <div className="auth-glow g1" /><div className="auth-glow g2" />
      <div className="auth-hero">
        <img className="auth-logo" src="/servtec.png" alt="Logo de Services Technology · ServTec GS" width={120} height={120} />
        <h1>Administrativo</h1>
        <p className="auth-tag">Vende, cobra y controla tu comercio en Venezuela, en dólares y bolívares.</p>
        <ul className="auth-feats">
          <li><span className="auth-ic">{IC.wifi}</span><div><b>Vende con o sin internet</b><small>Si se cae la conexión, sigues vendiendo.</small></div></li>
          <li><span className="auth-ic">{IC.rate}</span><div><b>Tasa BCV automática</b><small>Se actualiza sola durante el día.</small></div></li>
          <li><span className="auth-ic">{IC.shield}</span><div><b>Seguro y controlado</b><small>Cada persona ve solo lo que le corresponde.</small></div></li>
        </ul>
      </div>
      <Brand />
    </aside>
    <main className="auth-side">
      <form className="auth-card" onSubmit={submit} autoComplete="on">
        <div><h2>Bienvenido</h2><p className="auth-sub">Ingresa con tu usuario para continuar.</p></div>
        <div className="field"><label htmlFor="lu">Usuario o correo</label>
          <div className="auth-input"><span className="auth-in-ic">{IC.user}</span><input id="lu" autoCapitalize="none" autoComplete="username" placeholder="tu.usuario" value={user} onChange={(e) => setUser(e.target.value)} /></div></div>
        <div className="field"><label htmlFor="lp">Contraseña</label>
          <div className="auth-input"><span className="auth-in-ic">{IC.lock}</span><input id="lp" type={show ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••" value={pass} onChange={(e) => setPass(e.target.value)} />
            <button type="button" className="auth-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Ocultar contraseña' : 'Mostrar contraseña'}>{show ? IC.eyeOff : IC.eye}</button></div></div>
        {err && <p className="auth-err" role="alert">{err}</p>}
        <button className="btn big auth-btn" type="submit" disabled={busy}>{busy ? 'Entrando…' : <>Entrar <span aria-hidden="true">→</span></>}</button>
        <p className="auth-help">¿Olvidaste tu contraseña? Pídele una nueva al administrador de tu comercio.</p>
        <p className="auth-secure">{IC.lockSm} Conexión segura</p>
      </form>
    </main>
  </div>
}

const sv = (d: string, w = 22) => <svg width={w} height={w} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const IC = {
  wifi: sv('M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01M2 9a15 15 0 0 1 20 0'),
  rate: sv('M3 17l6-6 4 4 8-8M15 7h6v6'),
  shield: sv('M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4'),
  user: sv('M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10', 18),
  lock: sv('M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4', 18),
  lockSm: sv('M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4', 14),
  eye: sv('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6', 18),
  eyeOff: sv('M3 3l18 18M10.6 10.6a3 3 0 0 0 4.2 4.2M9.9 5.2A10.5 10.5 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.2 6.2C3.6 8 2 12 2 12s3.5 7 10 7c1.6 0 3-.4 4.3-1', 18),
}
