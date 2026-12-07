// País del comercio: moneda, impuestos, medios de pago, documento de identidad y textos.
// El país vigente lo fija la sesión al cargar el usuario (setCountry); el resto de la app lo consulta aquí.
export type Country = 'VE' | 'CL'
let cur: Country = 'VE'
export const setCountry = (c?: string | null) => { cur = c === 'CL' ? 'CL' : 'VE' }
export const country = () => cur
export const isCL = () => cur === 'CL'

export const COUNTRIES: Record<Country, { name: string; idLabel: string; idShort: string; idPlaceholder: string; phonePrefix: string; defaultIva: number }> = {
  VE: { name: 'Venezuela', idLabel: 'Cédula o RIF', idShort: 'RIF', idPlaceholder: 'J-00000000-0', phonePrefix: '58', defaultIva: 16 },
  CL: { name: 'Chile', idLabel: 'RUT', idShort: 'RUT', idPlaceholder: '12.345.678-5', phonePrefix: '56', defaultIva: 19 },
}
export const cfg = () => COUNTRIES[cur]

/** Billetes y monedas para contar la caja (moneda local en efectivo). */
export const CASH_DEN = { VE_usd: [100, 50, 20, 10, 5, 1], VE_ves: [500, 200, 100, 50, 20, 10, 5], CL: [20000, 10000, 5000, 2000, 1000, 500, 100, 50, 10] }

/** Chile: los precios se escriben con IVA incluido y se guardan netos (en centavos). */
export const grossOf = (net: number, taxable: boolean, iva: number) => (isCL() && taxable ? Math.round(net * (1 + iva / 100)) : net)
export const netOf = (gross: number, taxable: boolean, iva: number) => (isCL() && taxable ? Math.round(gross / (1 + iva / 100)) : gross)

/** RUT chileno: valida el dígito verificador (módulo 11). Acepta puntos y guion. */
export function rutOk(rut: string) {
  const s = rut.replace(/[.\s]/g, '').toUpperCase(); const m = s.match(/^(\d{1,8})-?([\dK])$/); if (!m) return false
  let sum = 0, mul = 2; for (let i = m[1].length - 1; i >= 0; i--) { sum += Number(m[1][i]) * mul; mul = mul === 7 ? 2 : mul + 1 }
  const dv = 11 - (sum % 11); return m[2] === (dv === 11 ? '0' : dv === 10 ? 'K' : String(dv))
}
export const rutFormat = (rut: string) => { const s = rut.replace(/[^\dkK]/g, '').toUpperCase(); if (s.length < 2) return rut
  const body = s.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); return body + '-' + s.slice(-1) }
/** Revisa el documento del cliente según el país. Devuelve un aviso o ''. */
/** Datos del comercio que el proveedor fiscal exige; si falta alguno, las boletas y facturas se rechazan. */
export const fiscalMissing = (c: { legal_name?: string | null; rif?: string | null; giro?: string | null }) => {
  const m: string[] = []; if (!c.legal_name?.trim()) m.push('razón social')
  if (isCL()) { if (!rutOk(c.rif || '')) m.push('RUT válido del comercio'); if (!c.giro?.trim()) m.push('giro') }
  return m
}
/** RUT con puntos y guion (78.158.474-6) cuando es válido; cualquier otro documento queda como se escribió. */
export const idFmt = (doc?: string | null) => {
  if (!doc || !isCL() || !rutOk(doc)) return doc || ''
  const s = doc.replace(/[.\s-]/g, '').toUpperCase(), b = s.slice(0, -1)
  return b.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + s.slice(-1)
}
/** Diferencia de caja que se considera cuadrada: en Chile el efectivo se redondea a la decena (Ley 20.956), no hay monedas de $1 ni $5. */
export const cashTol = () => (isCL() ? 10 : 0.01)
export const docWarning = (doc: string) => (isCL() && doc.trim() && !rutOk(doc) ? 'El RUT no es válido: revisa el dígito verificador.' : '')

/** Chile: en boletas sobre 135 UF el SII exige identificar al comprador con su RUT (Ley 21.713).
 *  Valor de la UF aproximado (actualizar una vez al año); el aviso lo dice como monto aproximado. */
export const UF_APROX_CLP = 40000
export const BOLETA_RUT_CENTS = 135 * UF_APROX_CLP * 100
