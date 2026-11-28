import { useState, type FormEvent } from 'react'
import { sb, rpc } from '../lib/supabase'
import { useSession } from '../lib/session'
import { useToast } from '../ui/kit'

export const strong = (p: string) => p.length >= 8 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p)

/** Cambio de contraseña. forced=true: primera entrada, no se puede saltar. */
export default function ChangePassword({ forced }: { forced?: boolean }) {
  const { me, refresh, logout } = useSession(); const toast = useToast()
  const [cur, setCur] = useState(''); const [p1, setP1] = useState(''); const [p2, setP2] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('')
    if (!strong(p1)) return setErr('Usa al menos 8 caracteres, con minúsculas, mayúsculas y números.')
    if (p1 !== p2) return setErr('Las contraseñas nuevas no coinciden.')
    if (p1 === cur) return setErr('La nueva contraseña debe ser distinta.')
    setBusy(true)
    const { error } = await sb.auth.updateUser({ password: p1, current_password: cur } as any)
    if (error) { setBusy(false); return setErr(/current|incorrect|invalid/i.test(error.message) ? 'La contraseña actual no es correcta.' : /weak|pwned|leak/i.test(error.message) ? 'Esa contraseña es muy débil o conocida. Elige otra.' : error.message) }
    await rpc('password_changed').catch(() => {})
    setBusy(false); setCur(''); setP1(''); setP2(''); toast('Contraseña cambiada'); await refresh()
  }
  const form = <form onSubmit={submit} className="panel" style={{ maxWidth: 520 }}>
    {forced ? <><h3>Crea tu contraseña personal</h3><p className="note">Es tu primera vez entrando, {me?.name}. Por seguridad, cambia la contraseña que te entregaron.</p></>
      : <><h3>{me?.name}</h3><p className="note">Usuario <b>{me?.username}</b>{me?.company ? ' · ' + me.company.name : ''}</p></>}
    <div className="field" style={{ marginTop: 12 }}><label htmlFor="cp-o">Contraseña actual</label><input id="cp-o" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></div>
    <div className="field" style={{ marginTop: 8 }}><label htmlFor="cp-n">Nueva contraseña</label><input id="cp-n" type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} /></div>
    <div className="field" style={{ marginTop: 8 }}><label htmlFor="cp-r">Repite la nueva contraseña</label><input id="cp-r" type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} /></div>
    <p className="note" style={{ marginTop: 6 }}>Mínimo 8 caracteres, con minúsculas, mayúsculas y números.</p>
    {err && <p className="note" style={{ color: 'var(--red)' }} role="alert">{err}</p>}
    <div className="tools" style={{ marginTop: 10 }}><button className="btn" disabled={busy}>{busy ? 'Guardando…' : 'Cambiar contraseña'}</button>{forced && <button type="button" className="btn ghost" onClick={() => logout()}>Salir</button>}</div>
  </form>
  return forced ? <div style={{ minHeight: '100%', display: 'grid', placeItems: 'center', padding: 16 }}>{form}</div> : form
}
