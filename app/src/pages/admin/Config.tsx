import { useState } from 'react'
import { sb, rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { ROLES } from '../../lib/format'
import { audit } from '../../lib/data'
import { useLoad, Loading, Modal, Field, Credentials, useToast, LogoPicker } from '../../ui/kit'
import UserMenus from '../../ui/UserMenus'
import Activity from '../../ui/Activity'
import PayMethods from '../../ui/PayMethods'
import Branches from '../../ui/Branches'
import Respaldo from './Respaldo'
import { cfg, isCL, docWarning, fiscalMissing, idFmt } from '../../lib/country'

export default function Config() {
  const { me, refresh } = useSession(); const c = me!.company!; const toast = useToast()
  const [f, setF] = useState({ name: c.name, rif: c.rif, phone: c.phone || '', address: c.address || '', prefix: c.prefix, iva: String(c.iva), taxpayer: c.taxpayer, igtf: c.igtf, igtf_rate: String(c.igtf_rate ?? 3), max_discount: String(c.max_discount), receipt_footer: c.receipt_footer || '', show_receipt: c.show_receipt !== false, legal_name: c.legal_name || '', giro: c.giro || '', activity_code: c.activity_code || '', comuna: c.comuna || '', city: c.city || '' })
  const [busy, setBusy] = useState(false); const [list, setList] = useState(false); const [bulk, setBulk] = useState(false)
  const save = async () => {
    const iva = parseFloat(f.iva)
    if (isNaN(iva) || iva < 0 || iva > 100) return toast('El IVA debe estar entre 0 y 100');
    if (!f.name.trim()) return toast('Escribe el nombre del comercio'); if (docWarning(f.rif)) return toast('RUT del comercio: ' + docWarning(f.rif)); setBusy(true)
    const ir = parseFloat(f.igtf_rate); if (!(ir >= 0 && ir <= 10)) { toast('El porcentaje del IGTF debe estar entre 0 y 10'); setBusy(false); return }
    try { await rpc('update_settings', { p: { ...f, rif: idFmt(f.rif.trim()), igtf_rate: ir, iva, max_discount: undefined, name: f.name.trim(), receipt_footer: f.receipt_footer.trim() } }); await refresh(); toast('Configuración guardada') } catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }
  return <div className="cols">
    <div className="panel"><h3>Datos del comercio</h3><div className="fgrid">
      <Field label="Nombre" id="cf-n"><input id="cf-n" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label={cfg().idShort} id="cf-r"><input id="cf-r" placeholder={cfg().idPlaceholder} value={f.rif} onChange={(e) => setF({ ...f, rif: e.target.value })} />{docWarning(f.rif) && <span className="note" style={{ color: 'var(--red)' }}>{docWarning(f.rif)}</span>}</Field>
      <Field label="Teléfono" id="cf-p"><input id="cf-p" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      <Field label="Dirección" id="cf-a"><input id="cf-a" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
      <Field label="Prefijo de documentos" id="cf-x"><input id="cf-x" maxLength={4} value={f.prefix} onChange={(e) => setF({ ...f, prefix: e.target.value.toUpperCase() })} /></Field></div>
      <h3 style={{ marginTop: 16 }}>Datos fiscales</h3><div className="fgrid">
      <Field label="Razón social" id="cf-rs"><input id="cf-rs" maxLength={120} value={f.legal_name} onChange={(e) => setF({ ...f, legal_name: e.target.value })} /></Field>
      {isCL() && <><Field label="Giro" id="cf-gi"><input id="cf-gi" maxLength={80} value={f.giro} onChange={(e) => setF({ ...f, giro: e.target.value })} /></Field>
        <Field label="Código de actividad económica (SII)" id="cf-ac"><input id="cf-ac" maxLength={10} inputMode="numeric" value={f.activity_code} onChange={(e) => setF({ ...f, activity_code: e.target.value })} /></Field>
        <Field label="Comuna" id="cf-co"><input id="cf-co" maxLength={60} value={f.comuna} onChange={(e) => setF({ ...f, comuna: e.target.value })} /></Field></>}
      <Field label="Ciudad" id="cf-ci"><input id="cf-ci" maxLength={60} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field></div>
      <p className="note" style={{ marginTop: 8 }}>Emisión de documentos fiscales: <b>{c.fiscal_provider === 'simulador' ? 'modo de prueba (simulador, sin validez tributaria)' : c.fiscal_provider === 'simulador_caida' ? 'modo de prueba con el proveedor caído (para probar la contingencia)' : c.fiscal_provider ? c.fiscal_provider : 'desactivada'}</b>. La activa el proveedor del sistema.</p>
      {c.fiscal_provider && fiscalMissing(c).length > 0 && <p className="note" id="cf-falta" style={{ marginTop: 6, color: 'var(--red)' }}><b>Las boletas y facturas se están rechazando:</b> falta {fiscalMissing(c).join(', ')}. Complétalo arriba y guarda; después reintenta los documentos rechazados desde Ventas.</p>}
      {isCL() && !c.fiscal_provider && <p className="note" style={{ marginTop: 6, color: 'var(--red)' }}>Recuerda: el SII exige boleta electrónica en <b>todas</b> las ventas, también las pagadas con tarjeta (Res. Ex. N.º 12 de 2025). Mientras la emisión no esté activada en Administrativo, el comprobante del sistema no reemplaza a la boleta: emítela con tu sistema autorizado o pide la activación al proveedor.</p>}
      <h3 style={{ marginTop: 16 }}>Impuestos y ventas</h3><div className="fgrid">
      <Field label="IVA general (%) · pon 0 si no cobras IVA" id="cf-i"><input id="cf-i" type="number" min={0} max={100} step="0.5" value={f.iva} onChange={(e) => setF({ ...f, iva: e.target.value })} /></Field>
      {!isCL() && <><Field label="Tipo de contribuyente" id="cf-ce"><select id="cf-ce" value={f.taxpayer} onChange={(e) => setF({ ...f, taxpayer: e.target.value })}><option value="ordinario">Ordinario</option><option value="especial">Especial</option></select></Field>
      <Field label="IGTF en pagos en divisas" id="cf-ig"><select id="cf-ig" value={f.igtf ? '1' : '0'} onChange={(e) => setF({ ...f, igtf: e.target.value === '1' })}><option value="0">No cobrar</option><option value="1">Cobrar (agente de percepción)</option></select></Field>
      {f.igtf && <Field label="Porcentaje del IGTF (%) · hoy 3 %" id="cf-igr"><input id="cf-igr" type="number" min={0} max={10} step="0.5" value={f.igtf_rate} onChange={(e) => setF({ ...f, igtf_rate: e.target.value })} /></Field>}</>}</div>
      <p className="note" style={{ marginTop: 8 }}>{isCL() ? 'En Chile los precios se ingresan con IVA incluido y el total de cada venta se redondea al peso.' : 'Confirma con tu contador si debes cobrar IGTF. Se aplica a pagos en efectivo $ y Zelle, solo sobre lo que se aplica a la cuenta.'}</p>
      <h3 style={{ marginTop: 16 }}>Comprobante</h3>
      <Field label="Después de cada venta" id="cf-sr"><select id="cf-sr" value={f.show_receipt ? '1' : '0'} onChange={(e) => setF({ ...f, show_receipt: e.target.value === '1' })}><option value="1">Mostrar el comprobante</option><option value="0">Venta rápida: no mostrarlo (se puede ver desde el aviso o en Ventas)</option></select></Field>
      <Field label="Mensaje al pie" id="cf-ft"><input id="cf-ft" maxLength={120} placeholder="Gracias por su compra · Cambios en 7 días con este ticket" value={f.receipt_footer} onChange={(e) => setF({ ...f, receipt_footer: e.target.value })} /></Field>
      <button className="btn" style={{ marginTop: 12 }} onClick={save} disabled={busy}>{busy ? 'Guardando…' : 'Guardar configuración'}</button></div>
    <div className="panel"><h3>Logo del comercio</h3><LogoPicker companyId={c.id} path={c.logo_path} onChange={() => refresh()} />
      <h3 style={{ marginTop: 16 }}>Listas de precios</h3><table><tbody>{c.price_lists.map((l) => <tr key={l.key}><td><b>{l.name}</b></td><td className="sub r">{l.key === 'detal' ? 'lista base' : ''}</td></tr>)}</tbody></table>
      <div className="tools" style={{ marginTop: 10 }}><button className="btn ghost" onClick={() => setList(true)}>+ Nueva lista</button><button className="btn ghost" onClick={() => setBulk(true)}>Ajuste masivo de precios</button></div>
      <p className="note">Cada cliente tiene su lista asignada en Clientes. Los precios de cada producto se editan en Inventario.</p>
      <h3 style={{ marginTop: 16 }}>Plan</h3><p className="note">Plan <b>{c.plan}</b>. Próximo documento con prefijo <b>{c.prefix}</b>. Para cambiar de plan o agregar administradores, contacta a soporte.</p></div>
    <div className="panel"><h3>Métodos de pago</h3><PayMethods /></div>
    <div className="panel"><h3>Topes de descuento por rol</h3><Caps /></div>
    <div className="panel"><h3>Cuentas por cobrar</h3><Grace /></div>
    <div className="panel"><h3>Sucursales y bodegas</h3><Branches /></div>
    {me!.role === 'admin' && <div className="panel"><h3>Respaldo de tus datos</h3><Respaldo /></div>}
    <div className="panel" style={{ gridColumn: '1/-1' }}><h3>Registro de actividad</h3><p className="note">Cambios de precios, costos, configuración, usuarios y clientes, y las exportaciones de datos: quién, cuándo, el valor anterior y el nuevo.</p><Activity filters limit={150} /></div>
    {list && <NewList onClose={() => setList(false)} onDone={async () => { setList(false); await refresh() }} />}
    {bulk && <BulkPrices onClose={() => setBulk(false)} />}
  </div>
}

function Caps() {
  const { me, refresh } = useSession(); const co = me!.company!; const toast = useToast(); const cur = co.discount_caps || { empleado: { pct: Number(co.max_discount), amt: null }, supervisor: { pct: 100, amt: null } }
  const init = (r: string) => ({ pct: String(cur[r]?.pct ?? (r === 'supervisor' ? 100 : co.max_discount)), amt: cur[r]?.amt != null ? String(Number(cur[r].amt) / 100) : '' })
  const [v, setV] = useState<Record<string, { pct: string; amt: string }>>(() => ({ empleado: init('empleado'), supervisor: init('supervisor') })); const [busy, setBusy] = useState(false)
  const save = async () => { const p: any = {}
    for (const r of ['empleado', 'supervisor']) { const pct = parseFloat(v[r].pct), amt = v[r].amt.trim() === '' ? null : parseFloat(v[r].amt)
      if (isNaN(pct) || pct < 0 || pct > 100) return toast('El tope en % va de 0 a 100'); if (amt !== null && (isNaN(amt) || amt < 0)) return toast('El tope en monto no puede ser negativo')
      p[r] = { pct, amt: amt === null ? null : Math.round(amt * 100) } }
    setBusy(true); try { await rpc('set_discount_caps', { p }); await refresh(); toast('Topes de descuento guardados') } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  const row = (r: string, label: string) => <><Field label={label + ': tope en %'} id={'dc-' + r[0] + 'p'}><input id={'dc-' + r[0] + 'p'} type="number" min={0} max={100} step="0.5" value={v[r].pct} onChange={(e) => setV({ ...v, [r]: { ...v[r], pct: e.target.value } })} /></Field>
    <Field label={label + ': tope en monto por venta (vacío = sin tope)'} id={'dc-' + r[0] + 'a'}><input id={'dc-' + r[0] + 'a'} type="number" min={0} step={isCL() ? 1 : 0.01} inputMode="decimal" value={v[r].amt} onChange={(e) => setV({ ...v, [r]: { ...v[r], amt: e.target.value } })} /></Field></>
  return <><p className="note">Por encima de su tope, la venta necesita la autorización de un supervisor (hasta el tope del supervisor) o del administrador, con su usuario y clave. El administrador no tiene tope. El monto es el descuento de la venta como aparece en el comprobante{isCL() ? ' (neto)' : ' (antes de IVA)'}. Los demás roles usan el tope del empleado.</p>
    <div className="fgrid" style={{ alignItems: 'end' }}>{row('empleado', 'Empleado')}{row('supervisor', 'Supervisor')}</div>
    <button className="btn" onClick={save} disabled={busy} style={{ marginTop: 10 }}>Guardar topes</button></>
}

function Grace() {
  const { me, refresh } = useSession(); const toast = useToast(); const [g, setG] = useState(String(me!.company!.credit_grace ?? 0)); const [busy, setBusy] = useState(false)
  const save = async () => { const n = parseInt(g); if (!(n >= 0 && n <= 90)) return toast('Los días de gracia van de 0 a 90'); setBusy(true)
    try { await rpc('set_credit_grace', { p_days: n }); await refresh(); toast('Días de gracia guardados') } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <><p className="note">Los días de crédito se asignan a cada cliente en Clientes. Cuando un cliente tiene deuda vencida, venderle a crédito lo autoriza un supervisor o el administrador; las ventas al contado nunca se bloquean.</p>
    <div className="fgrid" style={{ alignItems: 'end' }}><Field label="Días de gracia antes de bloquear el crédito" id="cg-d"><input id="cg-d" type="number" min={0} max={90} step={1} inputMode="numeric" value={g} onChange={(e) => setG(e.target.value)} /></Field>
      <button className="btn" onClick={save} disabled={busy}>Guardar</button></div></>
}

function NewList({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [n, setN] = useState(''); const [d, setD] = useState('15'); const [busy, setBusy] = useState(false)
  const save = async () => { setBusy(true); try { await rpc('add_price_list', { p_name: n, p_discount: parseFloat(d) || 0 }); toast('Lista ' + n.trim() + ' creada'); onDone() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <Modal title="Nueva lista de precios" onClose={onClose}><Field label="Nombre" id="nl-n"><input id="nl-n" maxLength={20} placeholder="Ej.: Distribuidor" value={n} onChange={(e) => setN(e.target.value)} /></Field>
    <Field label="Calcular desde Detal con un descuento de (%)" id="nl-p"><input id="nl-p" type="number" min={0} max={99} step="0.5" value={d} onChange={(e) => setD(e.target.value)} /></Field>
    <button className="btn big" onClick={save} disabled={busy}>Crear lista</button></Modal>
}

function BulkPrices({ onClose }: { onClose: () => void }) {
  const { me } = useSession(); const c = me!.company!; const toast = useToast()
  const { data, error } = useLoad(async () => { const [p, k] = await Promise.all([sb.from('products').select('id,category,prices'), rpc<{ id: string; cost: number }[]>('product_costs')]); if (p.error) throw new Error(p.error.message); const m = new Map(k.map((x) => [x.id, Number(x.cost)])); return (p.data as any[]).map((x) => ({ ...x, cost: m.get(x.id) || 0 })) }, [])
  const [f, setF] = useState({ list: 'detal', cat: '', mode: 'pct', v: '' }); const [busy, setBusy] = useState(false)
  if (!data) return <Modal title="Ajuste masivo de precios" onClose={onClose}><Loading error={error} /></Modal>
  const cats = [...new Set(data.map((p) => p.category))]
  const run = async () => { const v = parseFloat(f.v); if (isNaN(v)) return toast('Escribe el porcentaje'); setBusy(true); let n = 0
    for (const p of data.filter((x) => !f.cat || x.category === f.cat)) { const base = p.prices[f.list] ?? p.prices.detal ?? 0; const nv = f.mode === 'pct' ? Math.round(base * (1 + v / 100)) : Math.round(p.cost * (1 + v / 100))
      if (nv > 0) { const { error } = await sb.from('products').update({ prices: { ...p.prices, [f.list]: nv } }).eq('id', p.id); if (!error) n++ } }
    await audit(c.id, `Ajuste masivo en lista ${c.price_lists.find((l) => l.key === f.list)?.name}${f.cat ? ' (' + f.cat + ')' : ''}: ${f.mode === 'pct' ? v + '%' : 'margen ' + v + '% sobre costo'} a ${n} productos`)
    setBusy(false); toast(n + ' precios ajustados'); onClose() }
  return <Modal title="Ajuste masivo de precios" onClose={onClose}><div className="fgrid">
    <Field label="Lista" id="bk-l"><select id="bk-l" value={f.list} onChange={(e) => setF({ ...f, list: e.target.value })}>{c.price_lists.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}</select></Field>
    <Field label="Categoría" id="bk-c"><select id="bk-c" value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })}><option value="">Todas</option>{cats.map((x) => <option key={x}>{x}</option>)}</select></Field>
    <Field label="Método" id="bk-m"><select id="bk-m" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="pct">Subir o bajar %</option><option value="margin">Margen % sobre costo</option></select></Field>
    <Field label="Valor %" id="bk-v"><input id="bk-v" type="number" step="0.1" inputMode="decimal" placeholder="10" value={f.v} onChange={(e) => setF({ ...f, v: e.target.value })} /></Field></div>
    <p className="note">Ejemplo: margen 35% sobre costo en la lista Mayor para la categoría Herramientas. Queda en el registro de actividad.</p>
    <button className="btn big" onClick={run} disabled={busy}>{busy ? 'Aplicando…' : 'Aplicar'}</button></Modal>
}

// ---------------- usuarios del comercio ----------------
export function Usuarios() {
  const { me } = useSession(); const c = me!.company!; const toast = useToast()
  const { data, error, reload } = useLoad(async () => { const r = await sb.from('profiles').select('id,name,username,role,active,must_change_password,menus,branch_id').eq('company_id', c.id).order('name'); if (r.error) throw new Error(r.error.message); return r.data as any[] }, [])
  const { data: brs } = useLoad(async () => ((await sb.from('branches').select('id,name,is_main,active').eq('active', true).order('is_main', { ascending: false }).order('name')).data || []) as { id: string; name: string }[], [])
  const [nu, setNu] = useState(false); const [cred, setCred] = useState<any>(null); const [busy, setBusy] = useState(false); const [mu, setMu] = useState<string | null>(null)
  if (!data) return <Loading error={error} />
  const act = async (fn: () => Promise<any>, ok: string) => { setBusy(true); try { await fn(); toast(ok); reload() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <>
    <div className="tools"><button className="btn" onClick={() => setNu(true)}>+ Usuario</button><span className="note">Los administradores los crea el proveedor del sistema.</span></div>
    <div className="scroll"><table><thead><tr><th>Nombre</th><th>Rol</th><th>Usuario</th>{brs && brs.length > 1 && <th>Sucursal</th>}<th>Estado</th><th /></tr></thead><tbody>
      {data.map((u) => <tr key={u.id}><td><b>{u.name}</b>{u.must_change_password && <><br /><span className="sub">Debe cambiar su contraseña</span></>}</td><td>{u.role === 'admin' ? ROLES[u.role] : <select className="inp" style={{ width: 'auto' }} aria-label={'Rol de ' + u.name} value={u.role} disabled={busy}
          onChange={(e) => act(() => rpc('update_user', { p_user: u.id, p_name: u.name, p_role: e.target.value }), u.name + ' ahora es ' + ROLES[e.target.value])}>{STAFF.map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</select>}</td><td><code>{u.username}</code></td>
        {brs && brs.length > 1 && <td><select className="inp" style={{ width: 'auto' }} aria-label={'Sucursal de ' + u.name} value={u.branch_id || ''} disabled={busy}
          onChange={(e) => act(() => rpc('set_user_branch', { p_user: u.id, p_branch: e.target.value }), 'Sucursal de ' + u.name + ' actualizada')}>{brs.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></td>}
        <td>{u.active ? <span className="badge ok">Activo</span> : <span className="badge red">Inactivo</span>}</td>
        <td className="r">{u.role !== 'admin' && <><button className="btn sm ghost" onClick={() => setMu(u.id)}>Menú</button>{' '}<button className="btn sm ghost" disabled={busy} onClick={async () => { try { const r = await rpc('reset_password', { p_user: u.id }); setCred({ name: u.name, role: ROLES[u.role], username: r.username, password: r.password }) } catch (e: any) { toast(e.message) } }}>Nueva clave</button>{' '}
          <button className="btn sm ghost" disabled={busy} onClick={() => act(() => rpc('set_user_active', { p_user: u.id, p_active: !u.active }), u.active ? 'Usuario desactivado: ya no puede entrar' : 'Usuario activado')}>{u.active ? 'Desactivar' : 'Activar'}</button></>}</td></tr>)}</tbody></table></div>
    <div className="panel" style={{ marginTop: 16 }}><h3>Qué puede hacer cada rol</h3><div className="cols3"><div><b>Administrador</b><p className="note">Todo el comercio: reportes, compras, gastos, inventario, costos, precios, devoluciones, usuarios y configuración.</p></div>
      <div><b>Supervisor</b><p className="note">Vende y ve todas las ventas y turnos; fuerza cierres de caja, verifica pagos, hace devoluciones y autoriza con su clave devoluciones y ventas a crédito sobre el límite. Gastos y reportes sin costos ni utilidad.</p></div>
      <div><b>Inventario</b><p className="note">Productos (sin cambiar precios de venta), costos, ajustes de existencia, traslados entre bodegas e importación.</p></div>
      <div><b>Compras</b><p className="note">Proveedores, compras y sus pagos; crea y edita productos (sin cambiar precios de venta) y ve costos.</p></div>
      <div><b>Vendedor</b><p className="note">Vender, ver sus propias ventas, su turno de caja, consultar existencias sin costos y registrar clientes. Descuentos hasta el tope.</p></div>
      <div><b>Proveedor (super admin)</b><p className="note">Crea comercios y administradores, suspende cuentas y da soporte.</p></div></div></div>
    {mu && (() => { const u = data.find((x) => x.id === mu); return u && <Modal title={'Menú de ' + u.name} onClose={() => setMu(null)}><UserMenus key={(u.menus || []).join()} userId={u.id} role={u.role} userMenus={u.menus} companyMenus={c.menus} onSaved={() => { setMu(null); reload() }} /></Modal> })()}
    {nu && <NewSeller onClose={() => setNu(false)} onDone={(cr) => { setNu(false); setCred(cr); reload() }} />}
    {cred && <Credentials company={c.name} list={[cred]} onClose={() => setCred(null)} />}
  </>
}

const STAFF = ['empleado', 'supervisor', 'inventario', 'compras']

function NewSeller({ onClose, onDone }: { onClose: () => void; onDone: (c: any) => void }) {
  const { me } = useSession(); const c = me!.company!; const toast = useToast(); const [role, setRole] = useState('empleado'); const [n, setN] = useState(''); const [u, setU] = useState(''); const [busy, setBusy] = useState(false)
  const base = c.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ')[0] || 'tienda'
  const save = async () => { setBusy(true); try { const r = await rpc('create_user', { p_company: c.id, p_name: n, p_username: u, p_role: role }); onDone({ name: n, role: ROLES[role], username: r.username, password: r.password }) } catch (e: any) { toast(e.message); setBusy(false) } }
  return <Modal title="Nuevo usuario" onClose={onClose}><div className="fgrid">
    <Field label="Rol" id="nu-r" full><select id="nu-r" value={role} onChange={(e) => setRole(e.target.value)}>{STAFF.map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</select></Field>
    <Field label="Nombre" id="nu-n"><input id="nu-n" value={n} onChange={(e) => { setN(e.target.value); if (!u || u.startsWith(base + '.')) setU(base + '.' + (e.target.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(' ')[0] || '')) }} /></Field>
    <Field label="Usuario" id="nu-u"><input id="nu-u" autoCapitalize="none" value={u} onChange={(e) => setU(e.target.value)} /></Field></div>
    <p className="note">La contraseña se genera en el servidor y se muestra una sola vez. Al entrar por primera vez deberá cambiarla.</p>
    <button className="btn big" onClick={save} disabled={busy}>Crear usuario</button></Modal>
}
