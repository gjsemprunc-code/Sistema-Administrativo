import { useState } from 'react'
import { sb } from '../lib/supabase'
import { useSession } from '../lib/session'
import { cfg, docWarning, idFmt } from '../lib/country'
import { type Customer } from '../lib/pos'
import { Modal, Field } from './kit'
import FiscalFields, { emptyFiscal, fiscalRow } from './FiscalFields'

/** Crear un cliente con sus datos fiscales (desde Vender o al cambiar una venta a factura). */
export default function NewCustomer({ doc, onClose, onDone, label }: { doc: string; onClose: () => void; onDone: (k: Customer) => void; label?: string }) {
  const { me } = useSession(); const looksDoc = /\d{5,}/.test(doc)
  const [f, setF] = useState({ name: looksDoc ? '' : doc, doc: looksDoc ? doc : '', phone: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [fx, setFx] = useState(emptyFiscal())
  const save = async () => {
    if (!f.name.trim()) return setErr('Escribe el nombre'); if (docWarning(f.doc)) return setErr(docWarning(f.doc)); setBusy(true)
    const { data, error } = await sb.from('customers').insert({ company_id: me!.company!.id, name: f.name.trim(), doc: idFmt(f.doc.trim()) || null, phone: f.phone.trim() || null, ...fiscalRow(fx) }).select('id,name,doc,phone,price_list,credit_limit,address,comuna,city,email,giro').single()
    setBusy(false); if (error) return setErr(/duplicate|unique/i.test(error.message) ? 'Ya existe un cliente con ese ' + cfg().idLabel : error.message)
    onDone(data as Customer)
  }
  return <Modal title="Nuevo cliente" onClose={onClose}><div className="fgrid">
    <Field label="Nombre o razón social" id="nk-n"><input id="nk-n" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <Field label={cfg().idLabel} id="nk-d"><input id="nk-d" maxLength={20} placeholder={cfg().idPlaceholder} value={f.doc} onChange={(e) => setF({ ...f, doc: e.target.value })} />{docWarning(f.doc) && <span className="note" style={{ color: 'var(--red)' }}>{docWarning(f.doc)}</span>}</Field>
    <Field label="Teléfono" id="nk-p"><input id="nk-p" type="tel" maxLength={20} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
    <FiscalFields f={fx} set={setFx} prefix="vk" /></div>
    {err && <p className="note" style={{ color: 'var(--red)' }} role="alert">{err}</p>}
    <button className="btn big" onClick={save} disabled={busy}>{label || 'Guardar y usar en esta venta'}</button></Modal>
}
