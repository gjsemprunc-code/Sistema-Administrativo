import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { logoUrl, uploadLogo, removeLogo } from '../lib/logo'

// ---------- avisos (toast) ----------
export type ToastAction = { label: string; onClick: () => void }
const ToastCtx = createContext<(m: string, action?: ToastAction) => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState(''); const [act, setAct] = useState<ToastAction | null>(null); const [on, setOn] = useState(false); const t = useRef<number | undefined>(undefined)
  const show = useCallback((m: string, action?: ToastAction) => { setMsg(m); setAct(action || null); setOn(true); window.clearTimeout(t.current); t.current = window.setTimeout(() => setOn(false), action ? 7000 : 2800) }, [])
  return <ToastCtx.Provider value={show}>{children}<div className={'toast' + (on ? ' on' : '') + (act ? ' act' : '')} role="status"><span>{msg}</span>{act && on && <button className="toast-btn" onClick={() => { setOn(false); act.onClick() }}>{act.label}</button>}</div></ToastCtx.Provider>
}

// ---------- ventana modal ----------
export function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k) }, [onClose])
  return <div className="ov" onClick={(e) => e.target === e.currentTarget && onClose()}>
    <div className={'sheet' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
      <div className="mh"><h2>{title}</h2><button className="x" onClick={onClose} aria-label="Cerrar">×</button></div>
      {children}
    </div></div>
}

// ---------- campo de formulario ----------
export function Field({ label, id, children, full }: { label: string; id: string; children: ReactNode; full?: boolean }) {
  return <div className="field" style={full ? { gridColumn: '1/-1' } : undefined}><label htmlFor={id}>{label}</label>{children}</div>
}

// ---------- tarjeta de accesos generados ----------
export function Credentials({ company, list, onClose }: { company: string; list: { name: string; role: string; username: string; password: string }[]; onClose: () => void }) {
  const toast = useToast()
  const text = `Accesos a Administrativo · ${company}\n` + list.map((c) => `${c.role}: ${c.name}\nUsuario: ${c.username}\nContraseña: ${c.password}`).join('\n\n') + '\n\nDeberás cambiar la contraseña al entrar por primera vez.'
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toast('Accesos copiados') }
    catch { const x = document.createElement('textarea'); x.value = text; document.body.appendChild(x); x.select(); const ok = document.execCommand('copy'); x.remove(); toast(ok ? 'Accesos copiados' : 'No se pudo copiar; anótalos') }
  }
  return <Modal title="Accesos generados" onClose={onClose}>
    <p style={{ margin: 0 }}>Entrega estos datos a <b>{company}</b>. La contraseña solo se muestra ahora; al entrar por primera vez se pedirá cambiarla.</p>
    {list.map((c) => <div className="cred" key={c.username}><b>{c.name}</b> · {c.role}<br />Usuario: <code>{c.username}</code><br />Contraseña: <code>{c.password}</code></div>)}
    <div className="tools"><button className="btn" onClick={copy}>Copiar accesos</button><button className="btn ghost" onClick={onClose}>Listo</button></div>
  </Modal>
}

// ---------- carga de datos ----------
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState(''); const [n, setN] = useState(0)
  useEffect(() => { let live = true; setError(''); fn().then((d) => live && setData(d)).catch((e) => live && setError(e.message || String(e))); return () => { live = false } // eslint-disable-next-line
  }, [...deps, n])
  return { data, error, reload: () => setN((x) => x + 1) }
}

export const Loading = ({ error }: { error?: string }) => (error || !navigator.onLine) ? <p className="pstat due">{!navigator.onLine || /failed to fetch|network|load failed/i.test(error || '') ? 'Sin conexión: esta sección necesita internet. Puedes seguir vendiendo en Vender; las ventas se sincronizan al volver la conexión.' : error}</p> : <p className="empty">Cargando…</p>

export const Logo = ({ size = 22 }: { size?: number }) =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#14120a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 9h18l-1.5 10.5a1 1 0 0 1-1 .5h-13a1 1 0 0 1-1-.5z" /><path d="M8 9V6a4 4 0 0 1 8 0v3" /></svg>

/** Marca del proveedor al pie: Services Technology · ServTec GS. */
export const Brand = ({ dark }: { dark?: boolean }) =>
  <a className={'brandfoot' + (dark ? ' dark' : '')} href="https://servtecgs.cl" target="_blank" rel="noopener noreferrer">
    <img src="/servtec.png" alt="" width={56} height={56} />
    <span><small>Desarrollado por</small><b>Services Technology · ServTec GS</b></span>
  </a>

/** Logo del comercio (o la canasta si no tiene). Si la imagen no carga, p. ej. sin internet, muestra la canasta. */
export function CoLogo({ path, size = 22 }: { path?: string | null; size?: number }) {
  const [bad, setBad] = useState(false); useEffect(() => setBad(false), [path])
  if (!path || bad) return <Logo size={size} />
  return <img className="co-logo" src={logoUrl(path)} alt="" onError={() => setBad(true)} />
}

/** Selector para subir, cambiar o quitar el logo de un comercio. */
export function LogoPicker({ companyId, path, onChange }: { companyId: string; path?: string | null; onChange: (p: string | null) => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const inp = useRef<HTMLInputElement>(null)
  const pick = async (f?: File) => { if (!f) return; setBusy(true)
    try { const p = await uploadLogo(companyId, f); onChange(p); toast('Logo actualizado') } catch (e: any) { toast(e.message) } finally { setBusy(false); if (inp.current) inp.current.value = '' } }
  const del = async () => { if (!window.confirm('¿Quitar el logo del comercio?')) return; setBusy(true)
    try { await removeLogo(companyId); onChange(null); toast('Logo quitado') } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <div className="logo-pick">
    <div className="lp-prev">{path ? <img src={logoUrl(path)} alt="Logo actual" /> : <span>Sin logo</span>}</div>
    <div><input ref={inp} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Archivo del logo" onChange={(e) => pick(e.target.files?.[0])} />
      <div className="tools" style={{ margin: 0 }}><button type="button" className="btn ghost" disabled={busy} onClick={() => inp.current?.click()}>{busy ? 'Subiendo…' : path ? 'Cambiar logo' : 'Subir logo'}</button>
        {path && <button type="button" className="btn ghost" disabled={busy} onClick={del}>Quitar</button>}</div>
      <p className="note" style={{ margin: '6px 0 0' }}>PNG, JPG o WebP. Se ajusta solo a 512 px. Aparece en el menú, las notas de entrega, los tickets y los reportes.</p></div>
  </div>
}

/** Aviso de versión nueva de la aplicación. */
export function UpdateBanner() {
  const [on, setOn] = useState(!!(window as any).__ccUpdate)
  useEffect(() => { const f = () => setOn(true); window.addEventListener('cc:update', f); return () => window.removeEventListener('cc:update', f) }, [])
  if (!on) return null
  return <div className="updbar" role="status"><span>Hay una versión nueva del sistema.</span><button className="btn sm" onClick={() => (window as any).__ccUpdate?.()}>Actualizar</button><button className="x" aria-label="Más tarde" onClick={() => setOn(false)}>×</button></div>
}
