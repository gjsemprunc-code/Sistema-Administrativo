import { useState } from 'react'
import { rpc } from '../../lib/supabase'
import { useSession } from '../../lib/session'
import { downloadXlsxBook, type Sheet } from '../../lib/files'
import { useToast } from '../../ui/kit'

// Respaldo del comercio: un Excel con una hoja por tabla. Lo arma el servidor (company_backup, solo administradores)
// y cada descarga queda en el registro de actividad.
type Col = [key: string, header: string, kind?: 'money' | 'date' | 'num' | 'bool' | 'prices']
const SHEETS: [key: string, name: string, cols: Col[]][] = [
  ['productos', 'Productos', [['codigo', 'Código'], ['barras', 'Código de barras'], ['nombre', 'Nombre'], ['categoria', 'Categoría'], ['unidad', 'Unidad'], ['costo', 'Costo', 'money'], ['precios', 'Precios', 'prices'], ['iva', 'Con IVA', 'bool'], ['existencia_total', 'Existencia total', 'num'], ['minimo', 'Mínimo', 'num'], ['activo', 'Activo', 'bool']]],
  ['existencias', 'Existencias', [['codigo', 'Código'], ['producto', 'Producto'], ['sucursal', 'Sucursal'], ['bodega', 'Bodega'], ['cantidad', 'Cantidad', 'num']]],
  ['clientes', 'Clientes', [['nombre', 'Nombre'], ['id', 'Documento'], ['telefono', 'Teléfono'], ['correo', 'Correo'], ['direccion', 'Dirección'], ['comuna', 'Comuna'], ['ciudad', 'Ciudad'], ['giro', 'Giro'], ['lista', 'Lista de precios'], ['limite_credito', 'Límite de crédito', 'money'], ['dias_credito', 'Días de crédito', 'num']]],
  ['proveedores', 'Proveedores', [['nombre', 'Nombre'], ['id', 'Documento'], ['telefono', 'Teléfono'], ['dias_credito', 'Días de crédito', 'num']]],
  ['ventas', 'Ventas', [['numero', 'Número'], ['fecha', 'Fecha', 'date'], ['documento', 'Documento'], ['estado', 'Estado'], ['cliente', 'Cliente'], ['cliente_id', 'Documento del cliente'], ['vendedor', 'Vendedor'], ['sucursal', 'Sucursal'], ['lista', 'Lista'], ['neto', 'Neto', 'money'], ['iva', 'IVA', 'money'], ['descuento', 'Descuento', 'money'], ['igtf', 'IGTF', 'money'], ['total', 'Total', 'money'], ['tasa', 'Tasa', 'num'], ['vence', 'Vence', 'date'], ['sin_conexion_horas', 'Horas sin conexión', 'num']]],
  ['detalle_ventas', 'Detalle de ventas', [['venta', 'Venta'], ['codigo', 'Código'], ['producto', 'Producto'], ['cantidad', 'Cantidad', 'num'], ['precio_neto', 'Precio neto', 'money'], ['precio_lista', 'Precio de lista', 'money'], ['descuento_pct', 'Descuento %', 'num'], ['costo', 'Costo', 'money'], ['tasa_iva', 'IVA %', 'num']]],
  ['pagos', 'Pagos', [['venta', 'Venta'], ['fecha', 'Fecha', 'date'], ['medio', 'Medio de pago'], ['monto', 'Monto (moneda del pago)', 'num'], ['en_dolares', 'Equivalente', 'money'], ['igtf', 'IGTF', 'money'], ['referencia', 'Referencia'], ['verificado', 'Verificado', 'bool']]],
  ['devoluciones', 'Devoluciones', [['numero', 'Número'], ['fecha', 'Fecha', 'date'], ['venta', 'Venta'], ['cliente', 'Cliente'], ['motivo', 'Motivo'], ['neto', 'Neto', 'money'], ['iva', 'IVA', 'money'], ['total', 'Total', 'money'], ['reintegro', 'Reintegro'], ['monto_reintegro', 'Monto reintegrado', 'num'], ['vuelve_al_stock', 'Vuelve al stock', 'bool']]],
  ['detalle_devoluciones', 'Detalle de devoluciones', [['devolucion', 'Devolución'], ['producto', 'Producto'], ['cantidad', 'Cantidad', 'num'], ['precio_neto', 'Precio neto', 'money'], ['tasa_iva', 'IVA %', 'num']]],
  ['compras', 'Compras', [['numero', 'Número'], ['fecha', 'Fecha', 'date'], ['proveedor', 'Proveedor'], ['documento_proveedor', 'Documento del proveedor'], ['total', 'Total', 'money'], ['estado', 'Estado'], ['vence', 'Vence', 'date'], ['pagado', 'Pagado', 'money']]],
  ['detalle_compras', 'Detalle de compras', [['compra', 'Compra'], ['producto', 'Producto'], ['cantidad', 'Cantidad', 'num'], ['costo', 'Costo', 'money']]],
  ['gastos', 'Gastos', [['fecha', 'Fecha', 'date'], ['tipo', 'Tipo'], ['categoria', 'Categoría'], ['descripcion', 'Descripción'], ['medio', 'Medio'], ['monto', 'Monto (moneda del pago)', 'num'], ['en_dolares', 'Equivalente', 'money']]],
  ['documentos_fiscales', 'Documentos fiscales', [['fecha', 'Fecha', 'date'], ['tipo', 'Tipo'], ['estado', 'Estado'], ['folio', 'Folio', 'num'], ['numero_control', 'Número de control'], ['venta', 'Venta'], ['devolucion', 'Devolución'], ['emitido', 'Emitido', 'date'], ['ambiente', 'Ambiente'], ['proveedor', 'Proveedor'], ['motivo', 'Motivo'], ['error', 'Error'], ['pdf', 'PDF oficial']]],
]
const two = (n: number) => String(n).padStart(2, '0')
const fday = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
const dt = (v: string) => { const d = new Date(v); return isNaN(+d) ? v : `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}` }
const val = (v: any, kind?: Col[2]) => v === null || v === undefined ? null
  : kind === 'money' ? Number(v) / 100 : kind === 'num' ? Number(v) : kind === 'date' ? dt(String(v)) : kind === 'bool' ? (v ? 'Sí' : 'No')
  : kind === 'prices' ? Object.entries(v as Record<string, number>).map(([k, x]) => `${k}: ${(Number(x) / 100).toFixed(2)}`).join('; ') : String(v)

export default function Respaldo() {
  const { me } = useSession(); const toast = useToast(); const now = new Date()
  const [mode, setMode] = useState<'mes' | 'anterior' | 'anio' | 'rango'>('mes'); const [busy, setBusy] = useState(false)
  const [from, setFrom] = useState(fday(new Date(now.getFullYear(), now.getMonth(), 1))); const [to, setTo] = useState(fday(now))
  if (me?.role !== 'admin') return null
  const range = (): [Date, Date] => {
    const y = now.getFullYear(), m = now.getMonth()
    if (mode === 'mes') return [new Date(y, m, 1), new Date(y, m + 1, 1)]
    if (mode === 'anterior') return [new Date(y, m - 1, 1), new Date(y, m, 1)]
    if (mode === 'anio') return [new Date(y - 1, m + 1, 1), new Date(y, m + 1, 1)]
    const [a, b] = [from, to].map((s) => s.split('-').map(Number)); return [new Date(a[0], a[1] - 1, a[2]), new Date(b[0], b[1] - 1, b[2] + 1)]
  }
  const go = async () => {
    const [a, b] = range(); if (!(b > a)) return toast('La fecha final debe ser posterior a la inicial')
    setBusy(true)
    try {
      const r = await rpc<any>('company_backup', { p_from: a.toISOString(), p_to: b.toISOString() })
      const co = r.comercio || {}
      const info: Sheet = { name: 'Comercio', header: ['Dato', 'Valor'], rows: [['Comercio', co.nombre], ['Razón social', co.razon_social], ['RIF / RUT', co.id], ['País', co.pais === 'CL' ? 'Chile' : 'Venezuela'], ['Giro', co.giro], ['Dirección', co.direccion],
        ['Período', `${dt(a.toISOString()).slice(0, 10)} al ${dt(new Date(+b - 1).toISOString()).slice(0, 10)}`], ['Generado', dt(r.generado)], ['Montos', 'Ventas, costos y totales en la moneda del comercio; los pagos y gastos en la moneda de cada pago']] }
      const sheets = [info, ...SHEETS.map(([k, name, cols]) => ({ name, header: cols.map((c) => c[1]), formats: cols.map((c) => (c[2] === 'money' ? '#,##0.00' : undefined)),
        rows: ((r[k] || []) as any[]).map((x) => cols.map(([key, , kind]) => val(x[key], kind))) }))]
      await downloadXlsxBook(`Respaldo ${co.nombre || ''} ${fday(a)} al ${fday(new Date(+b - 1))}`, sheets)
      toast(`Respaldo descargado: ${(r.ventas || []).length} ventas, ${(r.productos || []).length} productos y ${(r.clientes || []).length} clientes`)
    } catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }
  return <div id="respaldo">
    <p className="note" style={{ marginTop: 0 }}>Descarga un Excel con tus productos, existencias, clientes y proveedores, y las ventas, pagos, devoluciones, compras, gastos y documentos fiscales del período. Guárdalo en un lugar seguro: contiene datos de tus clientes. Cada descarga queda en el registro de actividad.</p>
    <div className="tools">{([['mes', 'Este mes'], ['anterior', 'Mes anterior'], ['anio', 'Últimos 12 meses'], ['rango', 'Elegir fechas']] as const).map(([k, l]) =>
      <button key={k} className={'chip' + (mode === k ? ' on' : '')} onClick={() => setMode(k)}>{l}</button>)}</div>
    {mode === 'rango' && <div className="tools"><label className="sub" htmlFor="rs-a">Desde</label><input className="inp" id="rs-a" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      <label className="sub" htmlFor="rs-b">Hasta</label><input className="inp" id="rs-b" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>}
    <button className="btn" id="rs-go" disabled={busy} onClick={go}>{busy ? 'Preparando…' : 'Descargar respaldo'}</button>
  </div>
}
