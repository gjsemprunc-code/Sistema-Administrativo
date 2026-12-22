import { useState } from 'react'
import { rpc } from '../lib/supabase'
import { MENU_OPTS, type Menus, type Role } from '../lib/menus'
import { ROLES } from '../lib/format'
import { useToast } from './kit'

/** Bloquear o desbloquear secciones del menú para un usuario. Lo bloqueado en el comercio no se puede habilitar aquí. */
export default function UserMenus({ userId, role, userMenus, companyMenus, onSaved }: { userId: string; role: string; userMenus: string[] | null; companyMenus: Menus | undefined; onSaved: () => void }) {
  const toast = useToast(); const r = (MENU_OPTS[role as Role] ? role : 'empleado') as Role; const opts = MENU_OPTS[r]
  const coOk = (id: string) => !companyMenus || !companyMenus[r] || companyMenus[r]!.includes(id)
  const init = userMenus || opts.map((o) => o[0])
  const [v, setV] = useState<string[]>(init); const [busy, setBusy] = useState(false)
  const dirty = [...v].sort().join() !== [...init].sort().join()
  const save = async (p: string[] | null, ok: string) => { setBusy(true)
    try { await rpc('set_user_menus', { p_user: userId, p }); toast(ok); onSaved() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  const all = v.length === opts.length
  return <div>
    <div className="menus"><fieldset><legend>{ROLES[r]} <span className="sub">({opts.filter((o) => v.includes(o[0]) && coOk(o[0])).length} de {opts.length} visibles)</span></legend>
      {opts.map(([id, label]) => <label key={id} className={'chk' + (coOk(id) ? '' : ' sub')} title={coOk(id) ? '' : 'Bloqueado para todo el comercio (se cambia en Comercios → Gestionar)'}>
        <input type="checkbox" disabled={!coOk(id)} checked={coOk(id) && v.includes(id)} onChange={() => setV(v.includes(id) ? v.filter((x) => x !== id) : [...v, id])} /> {label}{!coOk(id) && ' 🔒'}</label>)}
      <label className="chk sub"><input type="checkbox" checked disabled /> Mi cuenta (siempre)</label></fieldset></div>
    <div className="tools" style={{ marginTop: 8 }}>
      <button className="btn" disabled={busy || !dirty} onClick={() => { if (!v.length) return toast('Deja al menos una sección'); save(all ? null : v, 'Menú actualizado. Lo verá al recargar o volver a entrar.') }}>Guardar menú</button>
      {userMenus && <button className="btn ghost" disabled={busy} onClick={() => save(null, 'Menú restablecido')}>Desbloquear todo</button>}</div>
    <p className="note" style={{ margin: 0 }}>Desmarca lo que esta persona no debe ver. 🔒 = bloqueado para todo el comercio.</p>
  </div>
}
