import { useEffect, useRef, useState, type FormEvent } from 'react'
import { sb } from '../lib/supabase'
import { useSession } from '../lib/session'
import { useToast } from '../ui/kit'

const msg = (e: any) => /invalid|incorrect|expired|code/i.test(e?.message || '') ? 'Código incorrecto o vencido. Escribe el código que aparece ahora en la app.' : e?.message || String(e)
const totpFactors = async () => { const { data, error } = await sb.auth.mfa.listFactors(); if (error) throw error; return data }

function CodeInput({ value, onChange, id }: { value: string; onChange: (v: string) => void; id: string }) {
  return <input id={id} className="code-in" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={value}
    onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} autoFocus />
}

/** Al entrar: pide el código de 6 dígitos a quien tiene la verificación activa. */
export function MfaChallenge() {
  const { me, refresh, logout } = useSession(); const [code, setCode] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (code.length !== 6) return setErr('Escribe los 6 dígitos.'); setBusy(true); setErr('')
    try { const f = (await totpFactors()).totp[0]; if (!f) throw new Error('No hay verificación configurada')
      const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: f.id, code }); if (error) throw error; await refresh() }
    catch (x) { setErr(msg(x)); setCode('') } finally { setBusy(false) }
  }
  return <div className="center-page"><form onSubmit={submit} className="panel" style={{ maxWidth: 440 }}>
    <h3>Verificación en dos pasos</h3>
    <p className="note">Hola, {me?.name}. Abre tu app de autenticación (Google Authenticator, Microsoft Authenticator u otra) y escribe el código de 6 dígitos de <b>Administrativo</b>.</p>
    <div className="field" style={{ marginTop: 12 }}><label htmlFor="mfa-c">Código</label><CodeInput id="mfa-c" value={code} onChange={setCode} /></div>
    {err && <p className="note" style={{ color: 'var(--red)' }} role="alert">{err}</p>}
    <div className="tools" style={{ marginTop: 10 }}><button className="btn" disabled={busy}>{busy ? 'Verificando…' : 'Entrar'}</button><button type="button" className="btn ghost" onClick={() => logout()}>Salir</button></div>
    <p className="note">¿Perdiste el teléfono? Pide al proveedor del sistema que restablezca tu verificación.</p>
  </form></div>
}

/** Configurar la verificación: código QR + primer código. forced = super admin sin configurar. */
export function MfaSetup({ forced, onDone, onCancel }: { forced?: boolean; onDone?: () => void; onCancel?: () => void }) {
  const { me, refresh, logout } = useSession(); const toast = useToast()
  const [f, setF] = useState<{ id: string; qr: string; secret: string } | null>(null); const [code, setCode] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return; started.current = true
    ;(async () => {
      try {
        const all = (await totpFactors()).all.filter((x) => x.factor_type === 'totp' && x.status !== 'verified')
        for (const x of all) await sb.auth.mfa.unenroll({ factorId: x.id })           // intentos anteriores sin terminar
        const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Administrativo ' + new Date().toISOString().slice(0, 16), issuer: 'Administrativo ServTec' } as any)
        if (error) throw error; setF({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
      } catch (x) { setErr(msg(x)) }
    })()
  }, [])
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!f) return; if (code.length !== 6) return setErr('Escribe los 6 dígitos.'); setBusy(true); setErr('')
    try { const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: f.id, code }); if (error) throw error; toast('Verificación en dos pasos activada'); await refresh(); onDone?.() }
    catch (x) { setErr(msg(x)); setCode('') } finally { setBusy(false) }
  }
  const body = <form onSubmit={submit} className="panel" style={{ maxWidth: 520 }}>
    <h3>{forced ? 'Protege tu cuenta de super administrador' : 'Activar verificación en dos pasos'}</h3>
    {forced && <p className="note">Hola, {me?.name}. Por seguridad, la cuenta de super administrador necesita un código del teléfono además de la contraseña. Se configura una sola vez.</p>}
    <ol className="note" style={{ paddingLeft: 18, margin: '8px 0' }}>
      <li>Instala en tu teléfono <b>Google Authenticator</b> o <b>Microsoft Authenticator</b> (gratis).</li>
      <li>En la app, toca <b>+</b> y escanea este código QR.</li>
      <li>Escribe abajo el código de 6 dígitos que te muestra la app.</li></ol>
    {f ? <div className="mfa-qr"><img src={f.qr} alt="Código QR para la app de autenticación" width={180} height={180} />
      <div><span className="sub">¿No puedes escanear? Escribe esta clave en la app:</span><br /><code className="mfa-secret">{f.secret.match(/.{1,4}/g)?.join(' ')}</code></div></div>
      : !err && <p className="empty">Preparando…</p>}
    <div className="field" style={{ marginTop: 12 }}><label htmlFor="mfa-n">Código de 6 dígitos</label><CodeInput id="mfa-n" value={code} onChange={setCode} /></div>
    {err && <p className="note" style={{ color: 'var(--red)' }} role="alert">{err}</p>}
    <div className="tools" style={{ marginTop: 10 }}><button className="btn" disabled={busy || !f}>{busy ? 'Verificando…' : 'Activar'}</button>
      {forced ? <button type="button" className="btn ghost" onClick={() => logout()}>Salir</button> : <button type="button" className="btn ghost" onClick={onCancel}>Cancelar</button>}</div>
  </form>
  return forced ? <div className="center-page">{body}</div> : body
}

/** Mi cuenta: estado de la verificación, activar o desactivar (el super admin no puede desactivarla). */
export function MfaPanel() {
  const { me, aal, refresh } = useSession(); const toast = useToast(); const [setup, setSetup] = useState(false); const [busy, setBusy] = useState(false)
  const on = aal.next === 'aal2'
  if (setup) return <MfaSetup onDone={() => setSetup(false)} onCancel={async () => { setSetup(false); const all = (await totpFactors()).all.filter((x) => x.status !== 'verified'); for (const x of all) await sb.auth.mfa.unenroll({ factorId: x.id }) }} />
  const off = async () => {
    if (!window.confirm('¿Desactivar la verificación en dos pasos? Tu cuenta quedará protegida solo con la contraseña.')) return; setBusy(true)
    try { for (const x of (await totpFactors()).totp) { const { error } = await sb.auth.mfa.unenroll({ factorId: x.id }); if (error) throw error }
      await sb.auth.refreshSession(); await refresh(); toast('Verificación en dos pasos desactivada') } catch (x) { toast(msg(x)) } finally { setBusy(false) }
  }
  return <div className="panel" style={{ maxWidth: 520, marginTop: 16 }}><h3>Verificación en dos pasos</h3>
    {on ? <><p className="note"><span className="badge ok">Activa</span> Al entrar se te pide la contraseña y un código de tu teléfono.</p>
      {me?.role === 'super' ? <p className="note">Es obligatoria para el super administrador.</p> : <button className="btn ghost" disabled={busy} onClick={off}>Desactivar</button>}</>
      : <><p className="note">Agrega un código del teléfono además de la contraseña. Así, aunque alguien conozca tu contraseña, no podrá entrar.</p>
        <button className="btn" onClick={() => setSetup(true)}>Activar</button></>}
  </div>
}
