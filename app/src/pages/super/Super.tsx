import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { usd, fdate, ftime, ROLES, PLANS } from '../../lib/format'
import { Modal, Field, Credentials, useLoad, Loading, useToast, LogoPicker } from '../../ui/kit'
import { uploadLogo } from '../../lib/logo'

type Co = { id: string; name: string; business_type: string; rif: string; plan: string; status: string; created_at: string; prefix: string; logo_path: string | null }
type Prof = { id: string; company_id: string | null; role: string; name: string; username: string; active: boolean; must_change_password: boolean }
type Cred = { company: string; list: { name: string; role: string; username: string; password: string }[] }

const monthStart = () => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d.toISOString() }
const planBadge = (p: string) => <span className={'badge ' + (p === 'pro' ? 'pri' : p === 'prueba' ? 'tag' : '')}>{PLANS[p]?.n || p}</span>
const stBadge = (s: string) => s === 'activo' ? <span className="badge ok">Activo</span> : <span className="badge red">Suspendido</span>

async function loadAll() {
  const [c, p, s, n, l] = await Promise.all([
    sb.from('companies').select('id,name,business_type,rif,plan,status,created_at,prefix,logo_path').order('created_at'),
    sb.from('profiles').select('id,company_id,role,name,username,active,must_change_password').order('name'),
    sb.from('sales').select('company_id,total').gte('created_at', monthStart()),
    sb.from('credit_notes').select('company_id,total').gte('created_at', monthStart()),
    sb.from('audit_log').select('id,company_id,user_id,action,created_at').order('created_at', { ascending: false }).limit(200),
  ])
  for (const r of [c, p, s, n, l]) if (r.error) throw new Error(r.error.message)
  const month: Record<string, number> = {}
  s.data!.forEach((x: any) => month[x.company_id] = (month[x.company_id] || 0) + Number(x.total))
  n.data!.forEach((x: any) => month[x.company_id] = (month[x.company_id] || 0) - Number(x.total))
  return { companies: c.data as Co[], profiles: p.data as Prof[], month, log: l.data as any[] }
}

function ActList({ log, companies, profiles }: { log: any[]; companies: Co[]; profiles: Prof[] }) {
  if (!log.length) return <p className="empty">Sin actividad todavía.</p>
  return <table><tbody>{log.map((x) => <tr key={x.id}><td><span className="sub">{fdate(x.created_at)} {ftime(x.created_at)}</span><br />{x.action}</td>
    <td className="sub">{profiles.find((p) => p.id === x.user_id)?.name || '—'}{x.company_id && <><br />{companies.find((c) => c.id === x.company_id)?.name}</>}</td></tr>)}</tbody></table>
}

// ---------------- panel ----------------
export function SuperPanel() {
  const { data, error } = useLoad(loadAll)
  if (!data) return <Loading error={error} />
  const act = data.companies.filter((c) => c.status === 'activo')
  const mrr = act.reduce((a, c) => a + (PLANS[c.plan]?.fee || 0), 0)
  const tot = Object.values(data.month).reduce((a, b) => a + b, 0)
  const max = Math.max(1, ...data.companies.map((c) => data.month[c.id] || 0))
  return <>
    <div className="kpis">
      <div className="kpi hi"><small>Comercios activos</small><span className="num">{act.length}</span><em>de {data.companies.length} registrados</em></div>
      <div className="kpi"><small>Ingreso mensual estimado</small><span className="num">{usd(mrr)}</span><em>según el plan de cada comercio</em></div>
      <div className="kpi"><small>Usuarios activos</small><span className="num">{data.profiles.filter((p) => p.company_id && p.active).length}</span><em>administradores y vendedores</em></div>
      <div className="kpi"><small>Ventas de tus clientes este mes</small><span className="num">{usd(tot)}</span><em>netas de devoluciones</em></div>
    </div>
    <div className="cols">
      <div className="panel"><h3>Ventas del mes por comercio</h3><div className="blist">
        {data.companies.map((c) => { const v = data.month[c.id] || 0; return <div className="brow" key={c.id}><span>{c.name} {planBadge(c.plan)}</span><b className="r">{usd(v)}</b><i><b style={{ width: (v / max * 100) + '%' }} /></i></div> })}
        {!data.companies.length && <p className="empty">Aún no hay comercios. Crea el primero en la sección Comercios.</p>}
      </div></div>
      <div className="panel"><h3>Actividad reciente</h3><ActList log={data.log.slice(0, 8)} companies={data.companies} profiles={data.profiles} /></div>
    </div>
  </>
}

// ---------------- comercios ----------------
export function SuperComercios() {
  const { data, error, reload } = useLoad(loadAll); const toast = useToast()
  const [q, setQ] = useState(''); const [creating, setCreating] = useState(false); const [view, setView] = useState<string | null>(null); const [cred, setCred] = useState<Cred | null>(null)
  if (!data) return <Loading error={error} />
  const list = data.companies.filter((c) => !q || (c.name + c.rif).toLowerCase().includes(q.toLowerCase()))
  return <>
    <div className="tools"><input className="search" placeholder="Buscar comercio o RIF…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar comercio" /><button className="btn" onClick={() => setCreating(true)}>+ Nuevo comercio</button></div>
    <div className="scroll"><table><thead><tr><th>Comercio</th><th>Plan</th><th>Estado</th><th className="r">Usuarios</th><th className="r">Ventas del mes</th><th>Cliente desde</th><th /></tr></thead><tbody>
      {list.map((c) => <tr key={c.id}><td><b>{c.name}</b><br /><span className="sub">{c.business_type} · {c.rif}</span></td><td>{planBadge(c.plan)}</td><td>{stBadge(c.status)}</td>
        <td className="r">{data.profiles.filter((p) => p.company_id === c.id).length}</td><td className="r">{usd(data.month[c.id] || 0)}</td><td className="sub">{fdate(c.created_at)}</td>
        <td className="r"><button className="btn sm ghost" onClick={() => setView(c.id)}>Gestionar</button></td></tr>)}
      {!list.length && <tr><td colSpan={7} className="empty">No hay comercios{q ? ' con ese nombre' : ' todavía'}.</td></tr>}
    </tbody></table></div>
    {creating && <NewCompany onClose={() => setCreating(false)} onDone={(c) => { setCreating(false); setCred(c); reload(); toast('Comercio creado') }} />}
    {view && <CompanyView co={data.companies.find((c) => c.id === view)!} profiles={data.profiles.filter((p) => p.company_id === view)} onClose={() => setView(null)} onCred={setCred} onChange={reload} />}
    {cred && <Credentials company={cred.company} list={cred.list} onClose={() => setCred(null)} />}
  </>
}

const slug = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')[0] || 'comercio'

function NewCompany({ onClose, onDone }: { onClose: () => void; onDone: (c: Cred) => void }) {
  const [f, setF] = useState({ name: '', business_type: '', rif: '', phone: '', plan: 'prueba', prefix: '', admin_name: '', admin_username: '' })
  const [touched, setTouched] = useState({ u: false, p: false }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [logo, setLogo] = useState<File | null>(null); const toast = useToast()
  const set = (k: string, v: string) => setF((o) => {
    const n = { ...o, [k]: v }
    if (k === 'name') { if (!touched.u) n.admin_username = slug(v) + '.admin'; if (!touched.p) n.prefix = v.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 3).toUpperCase() }
    return n
  })
  const save = async () => {
    setErr(''); if (!f.name || !f.admin_name || !f.admin_username) return setErr('Completa el nombre del comercio, el administrador y su usuario.')
    setBusy(true)
    try { const r = await rpc('create_company', { p: f })
      if (logo) { try { await uploadLogo(r.company_id, logo) } catch (e: any) { toast('Comercio creado, pero el logo no se pudo subir: ' + e.message + '. Súbelo desde Gestionar.') } }
      onDone({ company: f.name, list: [{ name: f.admin_name, role: 'Administrador', username: r.username, password: r.password }] }) }
    catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return <Modal title="Nuevo comercio" onClose={onClose}>
    <div className="fgrid">
      <Field label="Nombre del comercio" id="nc-n"><input id="nc-n" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Ej.: Farmacia San José" /></Field>
      <Field label="Tipo de negocio" id="nc-t"><input id="nc-t" value={f.business_type} onChange={(e) => set('business_type', e.target.value)} placeholder="Farmacia, ferretería…" /></Field>
      <Field label="RIF" id="nc-r"><input id="nc-r" value={f.rif} onChange={(e) => set('rif', e.target.value)} placeholder="J-00000000-0" /></Field>
      <Field label="Teléfono" id="nc-p"><input id="nc-p" type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
      <Field label="Plan" id="nc-pl"><select id="nc-pl" value={f.plan} onChange={(e) => set('plan', e.target.value)}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.n}{p.fee ? ' · ' + usd(p.fee) + '/mes' : ' · gratis'}</option>)}</select></Field>
      <Field label="Prefijo de documentos" id="nc-x"><input id="nc-x" maxLength={4} value={f.prefix} onChange={(e) => { setTouched((t) => ({ ...t, p: true })); set('prefix', e.target.value) }} /></Field>
    </div>
    <Field label="Logo del comercio (opcional)" id="nc-l"><input id="nc-l" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setLogo(e.target.files?.[0] || null)} /></Field>
    <h3 style={{ margin: '6px 0 0' }}>Administrador del comercio</h3>
    <div className="fgrid">
      <Field label="Nombre" id="nc-an"><input id="nc-an" value={f.admin_name} onChange={(e) => set('admin_name', e.target.value)} /></Field>
      <Field label="Usuario" id="nc-au"><input id="nc-au" autoCapitalize="none" value={f.admin_username} onChange={(e) => { setTouched((t) => ({ ...t, u: true })); set('admin_username', e.target.value) }} /></Field>
    </div>
    <p className="note">La contraseña se genera en el servidor y se muestra una sola vez para que la entregues.</p>
    {err && <p className="note" style={{ color: 'var(--red)' }} role="alert">{err}</p>}
    <button className="btn big" onClick={save} disabled={busy}>{busy ? 'Creando…' : 'Crear comercio y accesos'}</button>
  </Modal>
}

function CompanyView({ co, profiles, onClose, onCred, onChange }: { co: Co; profiles: Prof[]; onClose: () => void; onCred: (c: Cred) => void; onChange: () => void }) {
  const toast = useToast(); const [f, setF] = useState({ name: co.name, rif: co.rif, plan: co.plan, business_type: co.business_type })
  const [nu, setNu] = useState<null | { name: string; username: string; role: string }>(null); const [busy, setBusy] = useState(false)
  const act = async (fn: () => Promise<any>, ok: string) => { setBusy(true); try { await fn(); toast(ok); onChange() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <Modal title={co.name} onClose={onClose} wide>
    <div className="tools">{stBadge(co.status)} {planBadge(co.plan)}<span className="sub">Cliente desde {fdate(co.created_at)} · prefijo {co.prefix}</span></div>
    <div className="fgrid">
      <Field label="Nombre" id="cv-n"><input id="cv-n" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="RIF" id="cv-r"><input id="cv-r" value={f.rif} onChange={(e) => setF({ ...f, rif: e.target.value })} /></Field>
      <Field label="Plan" id="cv-p"><select id="cv-p" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.n}</option>)}</select></Field>
      <Field label="Tipo" id="cv-t"><input id="cv-t" value={f.business_type} onChange={(e) => setF({ ...f, business_type: e.target.value })} /></Field>
    </div>
    <div className="tools">
      <button className="btn" disabled={busy} onClick={() => act(() => rpc('update_company', { p_id: co.id, p: f }), 'Comercio actualizado')}>Guardar cambios</button>
      <button className={'btn ' + (co.status === 'activo' ? 'red' : '')} disabled={busy} onClick={() => act(() => rpc('set_company_status', { p_id: co.id, p_status: co.status === 'activo' ? 'suspendido' : 'activo' }), co.status === 'activo' ? 'Acceso suspendido: sus usuarios no podrán entrar' : 'Acceso reactivado')}>{co.status === 'activo' ? 'Suspender acceso' : 'Reactivar acceso'}</button>
    </div>
    <h3 style={{ margin: '4px 0 0' }}>Logo</h3>
    <LogoPicker companyId={co.id} path={co.logo_path} onChange={() => onChange()} />
    <h3 style={{ margin: '4px 0 0' }}>Usuarios ({profiles.length})</h3>
    <UserTable list={profiles} busy={busy} onCred={(c) => onCred({ company: co.name, list: [c] })} act={act} />
    {nu ? <div className="panel" style={{ background: 'var(--zone)', border: 0 }}><div className="fgrid">
      <Field label="Nombre" id="nu-n"><input id="nu-n" value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} /></Field>
      <Field label="Usuario" id="nu-u"><input id="nu-u" autoCapitalize="none" value={nu.username} onChange={(e) => setNu({ ...nu, username: e.target.value })} placeholder={slug(co.name) + '.nombre'} /></Field>
      <Field label="Rol" id="nu-r"><select id="nu-r" value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value })}><option value="empleado">Vendedor</option><option value="admin">Administrador</option></select></Field></div>
      <div className="tools" style={{ marginTop: 10 }}><button className="btn" disabled={busy} onClick={async () => { setBusy(true); try { const r = await rpc('create_user', { p_company: co.id, p_name: nu.name, p_username: nu.username, p_role: nu.role }); onCred({ company: co.name, list: [{ name: nu.name, role: ROLES[nu.role], username: r.username, password: r.password }] }); setNu(null); onChange() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }}>Crear usuario</button><button className="btn ghost" onClick={() => setNu(null)}>Cancelar</button></div></div>
      : <button className="btn ghost" onClick={() => setNu({ name: '', username: '', role: 'empleado' })}>+ Agregar usuario</button>}
  </Modal>
}

function UserTable({ list, busy, onCred, act, showCo, companies }: { list: Prof[]; busy: boolean; onCred: (c: any) => void; act: (fn: () => Promise<any>, ok: string) => void; showCo?: boolean; companies?: Co[] }) {
  const toast = useToast()
  return <div className="scroll"><table><thead><tr><th>Nombre</th>{showCo && <th>Comercio</th>}<th>Rol</th><th>Usuario</th><th>Estado</th><th /></tr></thead><tbody>
    {list.map((u) => <tr key={u.id}><td><b>{u.name}</b>{u.must_change_password && <><br /><span className="sub">Debe cambiar su contraseña</span></>}</td>
      {showCo && <td className="sub">{companies?.find((c) => c.id === u.company_id)?.name || 'Plataforma'}</td>}<td>{ROLES[u.role]}</td><td><code>{u.username}</code></td>
      <td>{u.active ? <span className="badge ok">Activo</span> : <span className="badge red">Inactivo</span>}</td>
      <td className="r">{u.role !== 'super' && <><button className="btn sm ghost" disabled={busy} onClick={async () => { try { const r = await rpc('reset_password', { p_user: u.id }); onCred({ name: u.name, role: ROLES[u.role], username: r.username, password: r.password }) } catch (e: any) { toast(e.message) } }}>Nueva clave</button>{' '}
        <button className="btn sm ghost" disabled={busy} onClick={() => act(() => rpc('set_user_active', { p_user: u.id, p_active: !u.active }), u.active ? 'Usuario desactivado' : 'Usuario activado')}>{u.active ? 'Desactivar' : 'Activar'}</button></>}</td></tr>)}
    {!list.length && <tr><td colSpan={6} className="empty">Sin usuarios.</td></tr>}
  </tbody></table></div>
}

// ---------------- usuarios ----------------
export function SuperUsuarios() {
  const { data, error, reload } = useLoad(loadAll); const toast = useToast(); const [f, setF] = useState('todos'); const [cred, setCred] = useState<Cred | null>(null); const [busy, setBusy] = useState(false)
  if (!data) return <Loading error={error} />
  const list = data.profiles.filter((u) => u.role !== 'super' && (f === 'todos' || u.company_id === f))
  const act = async (fn: () => Promise<any>, ok: string) => { setBusy(true); try { await fn(); toast(ok); reload() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <>
    <div className="chips" style={{ marginBottom: 12 }}><button className={'chip' + (f === 'todos' ? ' on' : '')} onClick={() => setF('todos')}>Todos</button>{data.companies.map((c) => <button key={c.id} className={'chip' + (f === c.id ? ' on' : '')} onClick={() => setF(c.id)}>{c.name}</button>)}</div>
    <UserTable list={list} busy={busy} showCo companies={data.companies} act={act} onCred={(c) => setCred({ company: data.companies.find((x) => x.id === list.find((u) => u.username === c.username)?.company_id)?.name || '', list: [c] })} />
    {cred && <Credentials company={cred.company} list={cred.list} onClose={() => setCred(null)} />}
  </>
}

// ---------------- actividad ----------------
export function SuperActividad() {
  const { data, error } = useLoad(loadAll); const [f, setF] = useState('todos')
  if (!data) return <Loading error={error} />
  return <>
    <div className="chips" style={{ marginBottom: 12 }}><button className={'chip' + (f === 'todos' ? ' on' : '')} onClick={() => setF('todos')}>Todos</button>{data.companies.map((c) => <button key={c.id} className={'chip' + (f === c.id ? ' on' : '')} onClick={() => setF(c.id)}>{c.name}</button>)}</div>
    <div className="panel"><ActList log={data.log.filter((x) => f === 'todos' || x.company_id === f)} companies={data.companies} profiles={data.profiles} /></div>
  </>
}
