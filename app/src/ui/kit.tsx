import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

// ---------- avisos (toast) ----------
const ToastCtx = createContext<(m: string) => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState(''); const [on, setOn] = useState(false); const t = useRef<number | undefined>(undefined)
  const show = useCallback((m: string) => { setMsg(m); setOn(true); window.clearTimeout(t.current); t.current = window.setTimeout(() => setOn(false), 2800) }, [])
  return <ToastCtx.Provider value={show}>{children}<div className={'toast' + (on ? ' on' : '')} role="status">{msg}</div></ToastCtx.Provider>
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
