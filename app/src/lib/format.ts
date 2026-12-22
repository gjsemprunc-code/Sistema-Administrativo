import { isCL } from './country'
/** Montos en centavos de la moneda base (enteros): dólares en Venezuela, pesos en Chile (sin decimales). */
export const usd = (c: number) => isCL()
  ? (c < 0 ? '-$' : '$') + Math.round(Math.abs(c) / 100).toLocaleString('es-CL')
  : (c < 0 ? '-$' : '$') + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const num = (n: number) => Number(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** Equivalente en bolívares (solo Venezuela; en Chile no hay segunda moneda). */
export const bs = (c: number, rate: number) => (isCL() ? '' : 'Bs ' + num((c / 100) * rate))
export const fdate = (t: string | number | Date) =>
  new Date(t).toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric' })
export const ftime = (t: string | number | Date) =>
  new Date(t).toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' })
export const ROLES: Record<string, string> = { super: 'Super administrador', admin: 'Administrador', supervisor: 'Supervisor', inventario: 'Inventario', compras: 'Compras', empleado: 'Vendedor' }
export const PLANS: Record<string, { n: string; fee: number }> = {
  prueba: { n: 'Prueba', fee: 0 }, basico: { n: 'Básico', fee: 800 }, pro: { n: 'Pro', fee: 1500 },
}
export const isToday = (t: string) => new Date(t).toDateString() === new Date().toDateString()
