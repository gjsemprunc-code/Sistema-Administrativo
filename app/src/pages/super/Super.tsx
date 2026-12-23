import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { usd, fdate, ftime, ROLES, PLANS } from '../../lib/format'
import { Modal, Field, Credentials, useLoad, Loading, useToast, LogoPicker } from '../../ui/kit'
import { uploadLogo } from '../../lib/logo'
import { MENU_OPTS, ALL_MENUS, COMPANY_ROLES, type Menus, type Role } from '../../lib/menus'
import UserMenus from '../../ui/UserMenus'
import { COUNTRIES, type Country } from '../../lib/country'

type Co = { id: string; name: string; business_type: string; rif: string; plan: string; status: string; created_at: string; prefix: string; logo_path: string | null; menus: Menus; show_receipt: boolean; max_branches?: number; country: Country; fiscal_provider: string | null }
type Prof = { id: string; company_id: string | null; role: string; name: string; username: string; active: boolean; must_change_password: boolean; menus: string[] | null }
type Cred = { company: string; list: { name: string; role: string; username: string; password: string }[] }

const monthStart = () => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d.toISOString() }
const planBadge = (p: string) => <span className={'badge ' + (p === 'pro' ? 'pri' : p === 'prueba' ? 'tag' : '')}>{PLANS[p]?.n || p}</span>
const stBadge = (s: string) => s === 'activo' ? <span className="badge ok">Activo</span> : <span className="badge red">Suspendido</span>

async function loadAll() {
  const [c, p, s, n, l] = await Promise.all([
    sb.from('companies').select('id,name,business_type,rif,plan,status,created_at,prefix,logo_path,menus,show_receipt,country,fiscal_provider,max_branches').order('created_at'),
    sb.from('profiles').select('id,company_id,role,name,username,active,must_change_password,menus').order('name'),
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


// ---------------- salud del sistema ----------------
type Health = { errors_24h: number; fiscal_late: number; fiscal_oldest: string | null; fiscal_rejected_24h: number
  errors: { message: string; route: string | null; version: string | null; count: number; users: number; companies: number; company: string | null; stack: string | null; last_at: string }[]
  jobs: { job: string; failed_24h: number; last_ok: string | null; last_error: string | null }[] }
const JOBS: Record<string, string> = { 'documentos-fiscales': 'Envío de documentos fiscales', 'tasa-bcv': 'Tasa BCV', 'limpiar-errores': 'Limpieza de errores' }

function Salud() {
  const { data: h, error } = useLoad(() => rpc<Health>('platform_health'))
  if (!h) return <Loading error={error} />
  const jobsBad = h.jobs.filter((j) => j.failed_24h > 0)
  const ok = !h.errors_24h && !h.fiscal_late && !h.fiscal_rejected_24h && !jobsBad.length
  return <div className="panel" id="salud"><h3>Salud del sistema <span className={'badge ' + (ok ? 'ok' : 'red')}>{ok ? 'Todo en orden' : 'Revisar'}</span></h3>
    <div className="kpis">
      <div className={'kpi' + (h.errors_24h ? ' warn' : '')}><small>Errores en pantallas</small><span className="num" id="sal-err">{h.errors_24h}</span><em>últimas 24 horas</em></div>
      <div className={'kpi' + (h.fiscal_late ? ' warn' : '')}><small>Documentos fiscales atrasados</small><span className="num" id="sal-fis">{h.fiscal_late}</span><em>{h.fiscal_oldest ? 'el más antiguo del ' + fdate(h.fiscal_oldest) + ' ' + ftime(h.fiscal_oldest) : 'pendientes hace más de 15 minutos'}</em></div>
      <div className={'kpi' + (h.fiscal_rejected_24h ? ' warn' : '')}><small>Documentos rechazados</small><span className="num" id="sal-rech">{h.fiscal_rejected_24h}</span><em>últimas 24 horas</em></div>
      <div className={'kpi' + (jobsBad.length ? ' warn' : '')}><small>Tareas programadas con fallas</small><span className="num" id="sal-jobs">{jobsBad.length}</span><em>de {h.jobs.length} tareas, últimas 24 horas</em></div>
    </div>
    {jobsBad.map((j) => <p className="sub" key={j.job}><b>{JOBS[j.job] || j.job}</b>: {j.failed_24h} fallas. Última correcta: {j.last_ok ? fdate(j.last_ok) + ' ' + ftime(j.last_ok) : 'nunca'}.{j.last_error && <> Error: {j.last_error}</>}</p>)}
    {h.errors.length > 0 && <div className="scroll"><table id="sal-tabla"><thead><tr><th>Error</th><th>Pantalla</th><th>Dónde</th><th className="r">Veces</th><th>Último</th></tr></thead><tbody>
      {h.errors.map((e, i) => <tr key={i}><td><details><summary>{e.message}</summary><pre className="stack">{e.stack || 'Sin traza'}</pre><span className="sub">Versión {e.version || '—'}</span></details></td>
        <td>{e.route || '—'}</td><td className="sub">{e.company || (e.companies ? e.companies + ' comercios' : 'Plataforma')} · {e.users} {e.users === 1 ? 'usuario' : 'usuarios'}</td>
        <td className="r">{e.count}</td><td className="sub">{fdate(e.last_at)} {ftime(e.last_at)}</td></tr>)}
    </tbody></table></div>}
  </div>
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
      <div className="panel"><h3>Ventas del mes por comercio{data.companies.length > 10 ? " (los 10 que más venden)" : ""}</h3><div className="blist">
        {[...data.companies].sort((x, y) => (data.month[y.id] || 0) - (data.month[x.id] || 0)).slice(0, 10).map((c) => { const v = data.month[c.id] || 0; return <div className="brow" key={c.id}><span>{c.name} {planBadge(c.plan)}</span><b className="r">{usd(v)}</b><i><b style={{ width: (v / max * 100) + '%' }} /></i></div> })}
        {!data.companies.length && <p className="empty">Aún no hay comercios. Crea el primero en la sección Comercios.</p>}
      </div></div>
      <div className="panel"><h3>Actividad reciente</h3><ActList log={data.log.slice(0, 8)} companies={data.companies} profiles={data.profiles} /></div>
    </div>
    <Salud />
  </>
}

// ---------------- comercios ----------------
export function SuperComercios() {
  const { data, error, reload } = useLoad(loadAll); const toast = useToast()
  const [q, setQ] = useState(''); const [creating, setCreating] = useState(false); const [view, setView] = useState<string | null>(null); const [cred, setCred] = useState<Cred | null>(null)
  if (!data) return <Loading error={error} />
  const list = data.companies.filter((c) => !q || (c.name + c.rif).toLowerCase().includes(q.toLowerCase()))
  return <>
    <div className="tools"><input className="search" placeholder="Buscar comercio, RIF o RUT…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar comercio" /><button className="btn" onClick={() => setCreating(true)}>+ Nuevo comercio</button></div>
    <div className="scroll"><table><thead><tr><th>Comercio</th><th>Plan</th><th>Estado</th><th className="r">Usuarios</th><th className="r">Ventas del mes</th><th>Cliente desde</th><th /></tr></thead><tbody>
      {list.map((c) => <tr key={c.id}><td><b>{c.name}</b><br /><span className="sub">{COUNTRIES[c.country || 'VE'].name} · {c.business_type} · {c.rif}</span></td><td>{planBadge(c.plan)}</td><td>{stBadge(c.status)}</td>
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
  const [f, setF] = useState({ name: '', business_type: '', rif: '', phone: '', plan: 'prueba', prefix: '', admin_name: '', admin_username: '' }); const [quick, setQuick] = useState(false); const [ctry, setCtry] = useState<Country>('VE')
  const [touched, setTouched] = useState({ u: false, p: false }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [logo, setLogo] = useState<File | null>(null); const toast = useToast(); const [menus, setMenus] = useState<RM>(ALL_MENUS)
  const set = (k: string, v: string) => setF((o) => {
    const n = { ...o, [k]: v }
    if (k === 'name') { if (!touched.u) n.admin_username = slug(v) + '.admin'; if (!touched.p) n.prefix = v.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 3).toUpperCase() }
    return n
  })
  const save = async () => {
    setErr(''); if (!f.name || !f.admin_name || !f.admin_username) return setErr('Completa el nombre del comercio, el administrador y su usuario.')
    setBusy(true)
    try { const r = await rpc('create_company', { p: f })
      if (quick || ctry !== 'VE') { try { await rpc('update_company', { p_id: r.company_id, p: { ...(quick ? { show_receipt: false } : {}), ...(ctry !== 'VE' ? { country: ctry } : {}) } }) } catch (e: any) { toast('Comercio creado, pero el país o la venta rápida no se guardaron: ' + e.message + '. Ajústalo desde Gestionar.') } }
      const full = COMPANY_ROLES.every((r) => menus[r].length === ALL_MENUS[r].length)
      if (!full) { try { await rpc('set_company_menus', { p_id: r.company_id, p: menus }) } catch (e: any) { toast('Comercio creado, pero el menú no se guardó: ' + e.message + '. Ajústalo desde Gestionar.') } }
      if (logo) { try { await uploadLogo(r.company_id, logo) } catch (e: any) { toast('Comercio creado, pero el logo no se pudo subir: ' + e.message + '. Súbelo desde Gestionar.') } }
      onDone({ company: f.name, list: [{ name: f.admin_name, role: 'Administrador', username: r.username, password: r.password }] }) }
    catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }
  return <Modal title="Nuevo comercio" onClose={onClose}>
    <div className="fgrid">
      <Field label="Nombre del comercio" id="nc-n"><input id="nc-n" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Ej.: Farmacia San José" /></Field>
      <Field label="Tipo de negocio" id="nc-t"><input id="nc-t" value={f.business_type} onChange={(e) => set('business_type', e.target.value)} placeholder="Farmacia, ferretería…" /></Field>
      <Field label="País" id="nc-c"><select id="nc-c" value={ctry} onChange={(e) => setCtry(e.target.value as Country)}><option value="VE">Venezuela ($ y Bs, tasa BCV, IVA 16 %)</option><option value="CL">Chile (pesos, IVA 19 %)</option></select></Field>
      <Field label={COUNTRIES[ctry].idShort} id="nc-r"><input id="nc-r" value={f.rif} onChange={(e) => set('rif', e.target.value)} placeholder={COUNTRIES[ctry].idPlaceholder} /></Field>
      <Field label="Teléfono" id="nc-p"><input id="nc-p" type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
      <Field label="Plan" id="nc-pl"><select id="nc-pl" value={f.plan} onChange={(e) => set('plan', e.target.value)}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.n}{p.fee ? ' · ' + usd(p.fee) + '/mes' : ' · gratis'}</option>)}</select></Field>
      <Field label="Prefijo de documentos" id="nc-x"><input id="nc-x" maxLength={4} value={f.prefix} onChange={(e) => { setTouched((t) => ({ ...t, p: true })); set('prefix', e.target.value) }} /></Field>
    </div>
    <Field label="Después de cada venta" id="nc-sr"><select id="nc-sr" value={quick ? '0' : '1'} onChange={(e) => setQuick(e.target.value === '0')}><option value="1">Mostrar el comprobante</option><option value="0">Venta rápida: no mostrarlo (abastos, bodegas)</option></select></Field>
    <Field label="Logo del comercio (opcional)" id="nc-l"><input id="nc-l" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setLogo(e.target.files?.[0] || null)} /></Field>
    <h3 style={{ margin: '6px 0 0' }}>Administrador del comercio</h3>
    <div className="fgrid">
      <Field label="Nombre" id="nc-an"><input id="nc-an" value={f.admin_name} onChange={(e) => set('admin_name', e.target.value)} /></Field>
      <Field label="Usuario" id="nc-au"><input id="nc-au" autoCapitalize="none" value={f.admin_username} onChange={(e) => { setTouched((t) => ({ ...t, u: true })); set('admin_username', e.target.value) }} /></Field>
    </div>
    <details className="menus-box"><summary>Menú habilitado <span className="sub">(por defecto todo)</span></summary><MenuEditor value={menus} onChange={setMenus} /></details>
    <p className="note">La contraseña se genera en el servidor y se muestra una sola vez para que la entregues.</p>
    {err && <p className="note" style={{ color: 'var(--red)' }} role="alert">{err}</p>}
    <button className="btn big" onClick={save} disabled={busy}>{busy ? 'Creando…' : 'Crear comercio y accesos'}</button>
  </Modal>
}

function CompanyView({ co, profiles, onClose, onCred, onChange }: { co: Co; profiles: Prof[]; onClose: () => void; onCred: (c: Cred) => void; onChange: () => void }) {
  const toast = useToast(); const [f, setF] = useState({ name: co.name, rif: co.rif, plan: co.plan, business_type: co.business_type, show_receipt: co.show_receipt !== false, country: (co.country || 'VE') as Country, fiscal_provider: co.fiscal_provider || '', max_branches: String(co.max_branches || 1) })
  const [nu, setNu] = useState<null | { name: string; username: string; role: string }>(null); const [busy, setBusy] = useState(false)
  const { data: provs } = useLoad(() => rpc<Prov[]>('fiscal_providers_list', { p_country: co.country || 'VE' }), [co.id, co.country])
  const act = async (fn: () => Promise<any>, ok: string) => { setBusy(true); try { await fn(); toast(ok); onChange() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <Modal title={co.name} onClose={onClose} wide>
    <div className="tools">{stBadge(co.status)} {planBadge(co.plan)}<span className="sub">Cliente desde {fdate(co.created_at)} · prefijo {co.prefix}</span></div>
    <div className="fgrid">
      <Field label="Nombre" id="cv-n"><input id="cv-n" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="País" id="cv-c"><select id="cv-c" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value as Country })}><option value="VE">Venezuela</option><option value="CL">Chile</option></select></Field>
      <Field label={COUNTRIES[f.country].idShort} id="cv-r"><input id="cv-r" value={f.rif} onChange={(e) => setF({ ...f, rif: e.target.value })} /></Field>
      <Field label="Plan" id="cv-p"><select id="cv-p" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>{Object.entries(PLANS).map(([k, p]) => <option key={k} value={k}>{p.n}</option>)}</select></Field>
      <Field label="Tipo" id="cv-t"><input id="cv-t" value={f.business_type} onChange={(e) => setF({ ...f, business_type: e.target.value })} /></Field>
      <Field label="Documentos fiscales" id="cv-fp"><select id="cv-fp" value={f.fiscal_provider} onChange={(e) => setF({ ...f, fiscal_provider: e.target.value })}><option value="">Desactivado (solo nota o comprobante)</option><option value="simulador">Simulador de pruebas (sin validez tributaria)</option><option value="simulador_caida">Simulador con el proveedor caído (probar contingencia)</option>{(provs || []).map((p) => <option key={p.code} value={p.code}>{p.name} (emisión real)</option>)}</select></Field>
      <Field label="Sucursales permitidas" id="cv-mb"><input id="cv-mb" type="number" min={1} max={50} step={1} value={f.max_branches} onChange={(e) => setF({ ...f, max_branches: e.target.value })} /></Field>
      <Field label="Después de cada venta" id="cv-sr"><select id="cv-sr" value={f.show_receipt ? '1' : '0'} onChange={(e) => setF({ ...f, show_receipt: e.target.value === '1' })}><option value="1">Mostrar el comprobante</option><option value="0">Venta rápida: no mostrarlo</option></select></Field>
    </div>
    <div className="tools">
      <button className="btn" disabled={busy} onClick={() => { if (f.country !== (co.country || 'VE') && !window.confirm(`¿Cambiar el país a ${COUNTRIES[f.country].name}? Cambian la moneda, los medios de pago y el IVA (${COUNTRIES[f.country].defaultIva} %). Las ventas ya registradas no se modifican.`)) return; act(() => rpc('update_company', { p_id: co.id, p: { ...f, max_branches: Math.min(50, Math.max(1, parseInt(f.max_branches) || 1)) } }), 'Comercio actualizado') }}>Guardar cambios</button>
      <button className={'btn ' + (co.status === 'activo' ? 'red' : '')} disabled={busy} onClick={() => act(() => rpc('set_company_status', { p_id: co.id, p_status: co.status === 'activo' ? 'suspendido' : 'activo' }), co.status === 'activo' ? 'Acceso suspendido: sus usuarios no podrán entrar' : 'Acceso reactivado')}>{co.status === 'activo' ? 'Suspender acceso' : 'Reactivar acceso'}</button>
    </div>
    <h3 style={{ margin: '4px 0 0' }}>Cuenta del proveedor fiscal</h3>
    <FiscalAccount co={co} provs={provs || []} />
    <h3 style={{ margin: '4px 0 0' }}>Menú habilitado</h3>
    <CompanyMenus co={co} onChange={onChange} />
    <h3 style={{ margin: '4px 0 0' }}>Logo</h3>
    <LogoPicker companyId={co.id} path={co.logo_path} onChange={() => onChange()} />
    <h3 style={{ margin: '4px 0 0' }}>Usuarios ({profiles.length})</h3>
    <UserTable list={profiles} companies={[co]} onCred={onCred} onChange={onChange} />
    {nu ? <div className="panel" style={{ background: 'var(--zone)', border: 0 }}><div className="fgrid">
      <Field label="Nombre" id="nu-n"><input id="nu-n" value={nu.name} onChange={(e) => setNu({ ...nu, name: e.target.value })} /></Field>
      <Field label="Usuario" id="nu-u"><input id="nu-u" autoCapitalize="none" value={nu.username} onChange={(e) => setNu({ ...nu, username: e.target.value })} placeholder={slug(co.name) + '.nombre'} /></Field>
      <Field label="Rol" id="nu-r"><select id="nu-r" value={nu.role} onChange={(e) => setNu({ ...nu, role: e.target.value })}><option value="empleado">Vendedor</option><option value="supervisor">Supervisor</option><option value="inventario">Inventario</option><option value="compras">Compras</option><option value="admin">Administrador</option></select></Field></div>
      <div className="tools" style={{ marginTop: 10 }}><button className="btn" disabled={busy} onClick={async () => { setBusy(true); try { const r = await rpc('create_user', { p_company: co.id, p_name: nu.name, p_username: nu.username, p_role: nu.role }); onCred({ company: co.name, list: [{ name: nu.name, role: ROLES[nu.role], username: r.username, password: r.password }] }); setNu(null); onChange() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }}>Crear usuario</button><button className="btn ghost" onClick={() => setNu(null)}>Cancelar</button></div></div>
      : <button className="btn ghost" onClick={() => setNu({ name: '', username: '', role: 'empleado' })}>+ Agregar usuario</button>}
  </Modal>
}

type Prov = { code: string; name: string }
type FAcc = { provider: string; environment: 'certificacion' | 'produccion'; settings: { cuenta?: string }; has_secret: boolean; secret_hint: string | null; updated_at: string }
/** Cuenta del comercio en el proveedor fiscal real. La clave se guarda cifrada (Supabase Vault) y nunca vuelve a mostrarse:
 *  solo sus últimos 4 caracteres. Activar la emisión real es un paso aparte: «Documentos fiscales» arriba. */
function FiscalAccount({ co, provs }: { co: Co; provs: Prov[] }) {
  const toast = useToast(); const { data, error, reload } = useLoad(async () => ({ a: await rpc<FAcc | null>('fiscal_account_get', { p_company: co.id }) }), [co.id]); const acc = data?.a
  const [f, setF] = useState<{ provider: string; environment: string; cuenta: string; secret: string } | null>(null); const [busy, setBusy] = useState(false)
  if (error) return <p className="note">{error}</p>
  if (!provs.length) return <p className="note" id="fa-none">Todavía no hay proveedores fiscales disponibles para {COUNTRIES[(co.country || 'VE') as Country].name}. Se agregan con cada adaptador.</p>
  const pname = (c: string) => provs.find((p) => p.code === c)?.name || c
  const save = async () => {
    if (!f) return; if (!f.provider) return toast('Elige el proveedor')
    if (f.secret && f.secret.trim().length < 8) return toast('La clave del proveedor debe tener al menos 8 caracteres')
    if (f.environment === 'produccion' && acc?.environment !== 'produccion' && !window.confirm('¿Pasar a producción? Los documentos que emita este comercio tendrán validez tributaria.')) return
    setBusy(true)
    try { await rpc('fiscal_account_set', { p_company: co.id, p_provider: f.provider, p_environment: f.environment, p_settings: { cuenta: f.cuenta.trim() }, p_secret: f.secret.trim() || null })
      setF(null); toast('Cuenta fiscal guardada'); reload() } catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }
  if (!f) return <div className="tools" id="fa">
    {acc ? <span>{pname(acc.provider)} · ambiente de <b>{acc.environment === 'produccion' ? 'producción' : 'certificación'}</b>{acc.settings?.cuenta ? ' · cuenta ' + acc.settings.cuenta : ''} · clave guardada ····{acc.secret_hint}</span>
      : data ? <span className="sub">Sin cuenta configurada</span> : <span className="sub">Cargando…</span>}
    <button className="btn ghost sm" id="fa-edit" onClick={() => setF({ provider: acc?.provider || provs[0].code, environment: acc?.environment || 'certificacion', cuenta: acc?.settings?.cuenta || '', secret: '' })}>{acc ? 'Cambiar' : 'Configurar'}</button>
  </div>
  return <div className="panel" style={{ background: 'var(--zone)', border: 0 }}><div className="fgrid">
    <Field label="Proveedor" id="fa-p"><select id="fa-p" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })}>{provs.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select></Field>
    <Field label="Ambiente" id="fa-e"><select id="fa-e" value={f.environment} onChange={(e) => setF({ ...f, environment: e.target.value })}><option value="certificacion">Certificación (pruebas, sin validez)</option><option value="produccion">Producción (documentos válidos)</option></select></Field>
    <Field label="Cuenta o usuario en el proveedor" id="fa-c"><input id="fa-c" maxLength={80} autoComplete="off" value={f.cuenta} onChange={(e) => setF({ ...f, cuenta: e.target.value })} /></Field>
    <Field label={acc?.has_secret ? 'Clave nueva (déjala vacía para conservar ····' + acc.secret_hint + ')' : 'Clave o token del proveedor'} id="fa-k"><input id="fa-k" type="password" autoComplete="new-password" maxLength={4000} value={f.secret} onChange={(e) => setF({ ...f, secret: e.target.value })} /></Field>
  </div>
    <p className="note">La clave se guarda cifrada y no se vuelve a mostrar. Para emitir documentos reales, después elige este proveedor en «Documentos fiscales» y guarda los cambios.</p>
    <div className="tools"><button className="btn" id="fa-save" disabled={busy} onClick={save}>Guardar cuenta fiscal</button><button className="btn ghost" onClick={() => setF(null)}>Cancelar</button></div></div>
}

type RM = Record<Role, string[]>
function MenuEditor({ value, onChange }: { value: RM; onChange: (v: RM) => void }) {
  const tog = (role: Role, id: string) => { const l = value[role]; onChange({ ...value, [role]: l.includes(id) ? l.filter((x) => x !== id) : [...l, id] }) }
  return <div className="menus">{COMPANY_ROLES.map((role) => <fieldset key={role}><legend>{ROLES[role]} <span className="sub">({value[role].length} de {MENU_OPTS[role].length})</span></legend>
    {MENU_OPTS[role].map(([id, label]) => <label key={id} className="chk"><input type="checkbox" checked={value[role].includes(id)} onChange={() => tog(role, id)} /> {label}</label>)}
    <label className="chk sub"><input type="checkbox" checked disabled /> Mi cuenta (siempre)</label></fieldset>)}</div>
}

function CompanyMenus({ co, onChange }: { co: Co; onChange: () => void }) {
  const toast = useToast(); const init = Object.fromEntries(COMPANY_ROLES.map((r) => [r, co.menus?.[r] || ALL_MENUS[r]])) as RM
  const [v, setV] = useState(init); const [busy, setBusy] = useState(false)
  const key = (m: RM) => JSON.stringify(COMPANY_ROLES.map((r) => [...m[r]].sort())); const dirty = key(v) !== key(init)
  const save = async () => { if (COMPANY_ROLES.some((r) => !v[r].length)) return toast('Cada rol debe tener al menos una sección'); setBusy(true)
    const full = COMPANY_ROLES.every((r) => v[r].length === ALL_MENUS[r].length)
    try { await rpc('set_company_menus', { p_id: co.id, p: full ? null : v }); toast('Menú actualizado. Los usuarios lo verán al volver a entrar o recargar.'); onChange() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <><MenuEditor value={v} onChange={setV} />
    <div className="tools" style={{ marginTop: 0 }}><button className="btn" disabled={busy || !dirty} onClick={save}>Guardar menú</button><button className="btn ghost" disabled={busy} onClick={() => setV(ALL_MENUS)}>Habilitar todo</button></div></>
}

function UserTable({ list, companies, showCo, onCred, onChange }: { list: Prof[]; companies: Co[]; showCo?: boolean; onCred: (c: Cred) => void; onChange: () => void }) {
  const [sel, setSel] = useState<string | null>(null); const u = list.find((x) => x.id === sel)
  const coName = (id: string | null) => companies.find((c) => c.id === id)?.name || 'Plataforma'
  return <><div className="scroll"><table><thead><tr><th>Nombre</th>{showCo && <th>Comercio</th>}<th>Rol</th><th>Estado</th><th /></tr></thead><tbody>
    {list.map((x) => <tr key={x.id}><td><b>{x.name}</b><br /><code className="sub">{x.username}</code>{x.must_change_password && <span className="sub"> · debe cambiar su contraseña</span>}</td>
      {showCo && <td className="sub">{coName(x.company_id)}</td>}<td>{ROLES[x.role]}</td>
      <td>{x.active ? <span className="badge ok">Activo</span> : <span className="badge red">Inactivo</span>}</td>
      <td className="r">{x.role !== 'super' && <button className="btn sm ghost" onClick={() => setSel(x.id)}>Gestionar</button>}</td></tr>)}
    {!list.length && <tr><td colSpan={5} className="empty">No hay usuarios con ese filtro.</td></tr>}
  </tbody></table></div>
    {u && <UserManage u={u} co={companies.find((c) => c.id === u.company_id)} coName={coName(u.company_id)} onClose={() => setSel(null)} onCred={onCred} onChange={onChange} />}</>
}

function UserManage({ u, co, coName, onClose, onCred, onChange }: { u: Prof; co?: Co; coName: string; onClose: () => void; onCred: (c: Cred) => void; onChange: () => void }) {
  const toast = useToast(); const [f, setF] = useState({ name: u.name, role: u.role }); const [busy, setBusy] = useState(false)
  const act = async (fn: () => Promise<any>, ok: string, close = false) => { setBusy(true); try { const r = await fn(); toast(ok); onChange(); if (close) onClose(); return r } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  const changed = f.name.trim() !== u.name || f.role !== u.role
  return <Modal title={u.name} onClose={onClose}>
    <p className="sub" style={{ margin: 0 }}>{coName} · usuario <code>{u.username}</code> · {u.active ? 'activo' : 'inactivo'}</p>
    <div className="fgrid">
      <Field label="Nombre" id="um-n"><input id="um-n" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Rol" id="um-r"><select id="um-r" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="empleado">Vendedor</option><option value="supervisor">Supervisor</option><option value="inventario">Inventario</option><option value="compras">Compras</option><option value="admin">Administrador</option></select></Field>
    </div>
    <div className="tools"><button className="btn" disabled={busy || !changed} onClick={() => act(() => rpc('update_user', { p_user: u.id, p_name: f.name, p_role: f.role }), 'Usuario actualizado')}>Guardar cambios</button></div>
    <h3 style={{ margin: '6px 0 0' }}>Menú que puede ver</h3>
    <UserMenus key={u.role + (u.menus || []).join()} userId={u.id} role={u.role} userMenus={u.menus} companyMenus={co?.menus} onSaved={onChange} />
    <h3 style={{ margin: '6px 0 0' }}>Acceso</h3>
    <div className="tools">
      <button className="btn ghost" disabled={busy} onClick={async () => { const r = await act(() => rpc('reset_password', { p_user: u.id }), 'Contraseña nueva generada'); if (r) { onCred({ company: coName, list: [{ name: u.name, role: ROLES[u.role], username: r.username, password: r.password }] }); onClose() } }}>Generar contraseña nueva</button>
      <button className={'btn ' + (u.active ? 'ghost' : '')} disabled={busy} onClick={() => act(() => rpc('set_user_active', { p_user: u.id, p_active: !u.active }), u.active ? 'Usuario desactivado: ya no puede entrar' : 'Usuario activado', true)}>{u.active ? 'Desactivar' : 'Activar'}</button>
      <button className="btn red" disabled={busy} onClick={() => { if (window.confirm(`¿Eliminar a ${u.name} (${u.username})? Esta acción no se puede deshacer.`)) act(() => rpc('delete_user', { p_user: u.id }), 'Usuario eliminado', true) }}>Eliminar</button>
    </div>
    <p className="note">Solo se pueden eliminar usuarios sin movimientos. Si ya vendió, abrió caja o registró compras, desactívalo: no podrá entrar y su historial se conserva.</p>
  </Modal>
}

function NewUser({ companies, initial, onClose, onDone }: { companies: Co[]; initial: string; onClose: () => void; onDone: (c: Cred) => void }) {
  const toast = useToast(); const [f, setF] = useState({ company: initial, name: '', username: '', role: 'empleado' }); const [touched, setTouched] = useState(false); const [busy, setBusy] = useState(false)
  const co = companies.find((c) => c.id === f.company)
  const set = (k: string, v: string) => setF((o) => { const n = { ...o, [k]: v }; const c2 = companies.find((c) => c.id === n.company); if (!touched && (k === 'name' || k === 'company') && c2) n.username = n.name.trim() ? slug(c2.name) + '.' + slug(n.name) : ''; return n })
  const save = async () => { if (!co) return toast('Elige el comercio'); setBusy(true)
    try { const r = await rpc('create_user', { p_company: co.id, p_name: f.name, p_username: f.username, p_role: f.role }); onDone({ company: co.name, list: [{ name: f.name, role: ROLES[f.role], username: r.username, password: r.password }] }) } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <Modal title="Nuevo usuario" onClose={onClose}>
    <Field label="Comercio" id="nw-c"><select id="nw-c" value={f.company} onChange={(e) => set('company', e.target.value)}><option value="">Elige un comercio…</option>{[...companies].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.id} value={c.id}>{c.name}{c.status !== 'activo' ? ' (suspendido)' : ''}</option>)}</select></Field>
    <div className="fgrid">
      <Field label="Nombre" id="nw-n"><input id="nw-n" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <Field label="Usuario" id="nw-u"><input id="nw-u" autoCapitalize="none" value={f.username} onChange={(e) => { setTouched(true); set('username', e.target.value) }} /></Field>
      <Field label="Rol" id="nw-r"><select id="nw-r" value={f.role} onChange={(e) => set('role', e.target.value)}><option value="empleado">Vendedor</option><option value="supervisor">Supervisor</option><option value="inventario">Inventario</option><option value="compras">Compras</option><option value="admin">Administrador</option></select></Field>
    </div>
    <p className="note">La contraseña se genera en el servidor y se muestra una sola vez.</p>
    <button className="btn big" onClick={save} disabled={busy}>{busy ? 'Creando…' : 'Crear usuario'}</button>
  </Modal>
}

/** Lista desplegable de comercios (sirve igual con 2 que con 200). */
function CoSelect({ companies, value, onChange, counts }: { companies: Co[]; value: string; onChange: (v: string) => void; counts?: Record<string, number> }) {
  return <select className="inp" aria-label="Comercio" value={value} onChange={(e) => onChange(e.target.value)} style={{ flex: '1 1 200px' }}>
    <option value="todos">Todos los comercios</option>
    {[...companies].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.id} value={c.id}>{c.name}{counts ? ` (${counts[c.id] || 0})` : ''}</option>)}
  </select>
}

// ---------------- usuarios ----------------
export function SuperUsuarios() {
  const { data, error, reload } = useLoad(loadAll); const [cred, setCred] = useState<Cred | null>(null); const [creating, setCreating] = useState(false)
  const [f, setF] = useState({ co: 'todos', q: '', role: 'todos', st: 'activos' })
  if (!data) return <Loading error={error} />
  const base = data.profiles.filter((u) => u.role !== 'super')
  const counts: Record<string, number> = {}; base.forEach((u) => { if (u.company_id) counts[u.company_id] = (counts[u.company_id] || 0) + 1 })
  const q = f.q.trim().toLowerCase()
  const list = base.filter((u) => (f.co === 'todos' || u.company_id === f.co) && (f.role === 'todos' || u.role === f.role)
    && (f.st === 'todos' || (f.st === 'activos') === u.active) && (!q || (u.name + ' ' + u.username).toLowerCase().includes(q)))
  return <>
    <div className="tools">
      <CoSelect companies={data.companies} value={f.co} onChange={(co) => setF({ ...f, co })} counts={counts} />
      <input className="search" placeholder="Buscar por nombre o usuario…" aria-label="Buscar usuario" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      <select className="inp" aria-label="Rol" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="todos">Todos los roles</option><option value="admin">Administradores</option><option value="supervisor">Supervisores</option><option value="inventario">Inventario</option><option value="compras">Compras</option><option value="empleado">Vendedores</option></select>
      <select className="inp" aria-label="Estado" value={f.st} onChange={(e) => setF({ ...f, st: e.target.value })}><option value="activos">Activos</option><option value="inactivos">Inactivos</option><option value="todos">Activos e inactivos</option></select>
      <button className="btn" onClick={() => setCreating(true)}>+ Nuevo usuario</button>
    </div>
    <p className="sub" style={{ margin: '0 0 8px' }}>{list.length} de {base.length} usuarios</p>
    <UserTable list={list} companies={data.companies} showCo={f.co === 'todos'} onCred={setCred} onChange={reload} />
    {creating && <NewUser companies={data.companies} initial={f.co === 'todos' ? '' : f.co} onClose={() => setCreating(false)} onDone={(c) => { setCreating(false); setCred(c); reload() }} />}
    {cred && <Credentials company={cred.company} list={cred.list} onClose={() => setCred(null)} />}
  </>
}

// ---------------- actividad ----------------
export function SuperActividad() {
  const { data, error } = useLoad(loadAll); const [f, setF] = useState('todos'); const [q, setQ] = useState('')
  if (!data) return <Loading error={error} />
  const t = q.trim().toLowerCase()
  return <>
    <div className="tools"><CoSelect companies={data.companies} value={f} onChange={setF} /><input className="search" placeholder="Buscar en la actividad…" aria-label="Buscar en la actividad" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    <div className="panel"><ActList log={data.log.filter((x) => (f === 'todos' || x.company_id === f) && (!t || x.action.toLowerCase().includes(t)))} companies={data.companies} profiles={data.profiles} /></div>
  </>
}
