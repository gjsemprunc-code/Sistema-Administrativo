import { Field } from './kit'
import { isCL } from '../lib/country'

export type FiscalData = { address: string; comuna: string; city: string; email: string; giro: string }
export const emptyFiscal = (k?: Partial<Record<keyof FiscalData, string | null>> | null): FiscalData =>
  ({ address: k?.address || '', comuna: k?.comuna || '', city: k?.city || '', email: k?.email || '', giro: k?.giro || '' })
/** Para guardar: vacío → null. */
export const fiscalRow = (f: FiscalData) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]))

/** Datos fiscales del cliente según el país. En Chile, giro y dirección son necesarios para emitir factura. */
export default function FiscalFields({ f, set, prefix }: { f: FiscalData; set: (f: FiscalData) => void; prefix: string }) {
  const cl = isCL()
  return <>
    {cl && <Field label="Giro (para factura)" id={prefix + '-g'}><input id={prefix + '-g'} maxLength={80} placeholder="Ej.: Venta al por menor" value={f.giro} onChange={(e) => set({ ...f, giro: e.target.value })} /></Field>}
    <Field label={cl ? 'Dirección (para factura)' : 'Domicilio fiscal'} id={prefix + '-a'}><input id={prefix + '-a'} maxLength={120} value={f.address} onChange={(e) => set({ ...f, address: e.target.value })} /></Field>
    {cl ? <Field label="Comuna" id={prefix + '-c'}><input id={prefix + '-c'} maxLength={60} value={f.comuna} onChange={(e) => set({ ...f, comuna: e.target.value })} /></Field>
      : <Field label="Ciudad" id={prefix + '-ci'}><input id={prefix + '-ci'} maxLength={60} value={f.city} onChange={(e) => set({ ...f, city: e.target.value })} /></Field>}
    <Field label="Correo (para enviar el documento)" id={prefix + '-e'}><input id={prefix + '-e'} type="email" maxLength={120} value={f.email} onChange={(e) => set({ ...f, email: e.target.value })} /></Field>
  </>
}

/** ¿Faltan datos para emitir factura en Chile? Devuelve el aviso o ''. */
export const facturaFalta = (k: { doc?: string | null; giro?: string | null; address?: string | null } | null, rutOk: (s: string) => boolean) =>
  !k ? 'Para emitir factura selecciona un cliente.' : !k.doc || !rutOk(k.doc) ? 'El cliente necesita un RUT válido para la factura.' : !k.giro || !k.address ? 'El cliente necesita giro y dirección para la factura (edítalo en Clientes).' : ''
