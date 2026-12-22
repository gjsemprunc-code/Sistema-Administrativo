// Configuración → Sucursales y bodegas.
import { useState } from 'react'
import { sb, rpc } from '../lib/supabase'
import { useSession } from '../lib/session'
import { isCL } from '../lib/country'
import { useLoad, Loading, Modal, Field, useToast } from './kit'

type B = { id: string; name: string; address: string | null; comuna: string | null; city: string | null; phone: string | null; sii_code: string | null; is_main: boolean; active: boolean }
type W = { id: string; name: string; branch_id: string; is_main: boolean; active: boolean }

export default function Branches() {
  const { me } = useSession(); const max = Number((me!.company as any).max_branches || 1)
  const { data, error, reload } = useLoad(async () => {
    const [b, w] = await Promise.all([sb.from('branches').select('*').order('is_main', { ascending: false }).order('name'), sb.from('warehouses').select('id,name,branch_id,is_main,active').order('is_main', { ascending: false }).order('name')])
    if (b.error) throw new Error(b.error.message); if (w.error) throw new Error(w.error.message)
    return { branches: b.data as B[], whs: w.data as W[] }
  }, [])
  const [eb, setEb] = useState<B | 'nueva' | null>(null); const [ew, setEw] = useState<{ w: W | null; branch: string } | null>(null)
  if (!data) return <Loading error={error} />
  return <>
    <p className="note">Cada sucursal tiene su bodega principal (la sala de ventas), de donde descuentan las ventas de sus cajeros. Puedes agregar bodegas (depósito, trastienda) y trasladar mercancía desde Inventario.</p>
    {data.branches.map((b) => <div key={b.id} style={{ borderTop: '1px solid var(--line,#e5e7eb)', padding: '10px 0', opacity: b.active ? 1 : 0.55 }}>
      <div className="mh" style={{ margin: 0 }}><span><b>{b.name}</b>{b.is_main && <span className="badge tag" style={{ marginLeft: 6 }}>Principal</span>}{!b.active && <span className="badge" style={{ marginLeft: 6 }}>Inactiva</span>}<br />
        <span className="sub">{[b.address, b.comuna, b.city].filter(Boolean).join(', ') || 'Sin dirección'}{b.sii_code ? ' · código SII ' + b.sii_code : ''}</span></span>
        <span><button className="btn sm ghost" onClick={() => setEb(b)}>Editar</button> {b.active && <button className="btn sm ghost" onClick={() => setEw({ w: null, branch: b.id })}>+ Bodega</button>}</span></div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>{data.whs.filter((w) => w.branch_id === b.id).map((w) =>
        <button key={w.id} className="chip" style={{ opacity: w.active ? 1 : 0.55 }} onClick={() => setEw({ w, branch: b.id })} title="Editar bodega">{w.name}{w.is_main ? ' · principal' : ''}{w.active ? '' : ' · inactiva'}</button>)}</div>
    </div>)}
    <div className="tools" style={{ marginTop: 10 }}><button className="btn ghost" disabled={data.branches.length >= max} onClick={() => setEb('nueva')}>+ Nueva sucursal</button>
      <span className="note">Tu plan permite {max} sucursal{max === 1 ? '' : 'es'}{data.branches.length >= max ? '. Para agregar más, contacta a soporte.' : '.'}</span></div>
    {eb && <EditBranch b={eb === 'nueva' ? null : eb} onClose={() => setEb(null)} onDone={() => { setEb(null); reload() }} />}
    {ew && <EditWh w={ew.w} branch={ew.branch} onClose={() => setEw(null)} onDone={() => { setEw(null); reload() }} />}
  </>
}

function EditBranch({ b, onClose, onDone }: { b: B | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false)
  const [f, setF] = useState({ name: b?.name || '', address: b?.address || '', comuna: b?.comuna || '', city: b?.city || '', phone: b?.phone || '', sii_code: b?.sii_code || '', active: b ? b.active : true })
  const save = async () => { setBusy(true); try { await rpc('save_branch', { p: { id: b?.id, ...f } }); toast(b ? 'Sucursal actualizada' : 'Sucursal creada con su bodega principal'); onDone() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  return <Modal title={b ? 'Editar ' + b.name : 'Nueva sucursal'} onClose={onClose}><div className="fgrid">
    <Field label="Nombre" id="br-n"><input id="br-n" maxLength={60} placeholder="Ej.: Sucursal Centro" value={f.name} onChange={set('name')} /></Field>
    <Field label="Teléfono" id="br-p"><input id="br-p" maxLength={30} value={f.phone} onChange={set('phone')} /></Field>
    <Field label="Dirección" id="br-a" full><input id="br-a" maxLength={150} value={f.address} onChange={set('address')} /></Field>
    {isCL() && <Field label="Comuna" id="br-c"><input id="br-c" maxLength={60} value={f.comuna} onChange={set('comuna')} /></Field>}
    <Field label="Ciudad" id="br-ci"><input id="br-ci" maxLength={60} value={f.city} onChange={set('city')} /></Field>
    {isCL() && <Field label="Código de sucursal SII (opcional)" id="br-s"><input id="br-s" maxLength={12} value={f.sii_code} onChange={set('sii_code')} /></Field>}</div>
    {b && !b.is_main && <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Activa</label>}
    <p className="note">{b ? 'Para desactivarla, primero cambia de sucursal a sus usuarios y traslada su existencia.' : 'Se crea con su bodega principal. Después asigna los cajeros en Usuarios.'}</p>
    <button className="btn big" onClick={save} disabled={busy || f.name.trim().length < 2}>Guardar</button></Modal>
}

function EditWh({ w, branch, onClose, onDone }: { w: W | null; branch: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const [name, setName] = useState(w?.name || ''); const [active, setActive] = useState(w ? w.active : true)
  const save = async () => { setBusy(true); try { await rpc('save_warehouse', { p: { id: w?.id, branch_id: branch, name, active } }); toast(w ? 'Bodega actualizada' : 'Bodega creada'); onDone() } catch (e: any) { toast(e.message) } finally { setBusy(false) } }
  return <Modal title={w ? 'Editar ' + w.name : 'Nueva bodega'} onClose={onClose}>
    <Field label="Nombre" id="wh-n"><input id="wh-n" maxLength={60} placeholder="Ej.: Depósito" value={name} onChange={(e) => setName(e.target.value)} /></Field>
    {w && !w.is_main && <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Activa</label>}
    {w && !w.is_main && <p className="note">Para desactivarla, primero traslada su existencia a otra bodega.</p>}
    <button className="btn big" onClick={save} disabled={busy || name.trim().length < 2}>Guardar</button></Modal>
}
